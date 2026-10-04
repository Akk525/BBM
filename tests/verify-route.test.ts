import { db } from "@/db/client";
import { authNonce, member, person, session, walletIdentity } from "@/db/schema";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { AUTH_STATE_COOKIE_NAME, decodeAuthState } from "@/lib/auth/state-cookie";
import { createVerifyHandler } from "@/lib/auth/verify";
import { eq } from "drizzle-orm";
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const NOW = new Date("2026-09-09T12:00:00Z");
const PRIVATE_KEY = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const account = privateKeyToAccount(PRIVATE_KEY);

function cookieStore() {
  return { set: vi.fn() };
}

function request(message: string, signature = `0x${"ab".repeat(65)}`) {
  return new Request("https://bum.example.com/api/auth/verify", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "bum.example.com",
      origin: "https://bum.example.com",
      "user-agent": "Vitest",
      "x-forwarded-for": "203.0.113.20",
    },
    body: JSON.stringify({ message, signature }),
  });
}

function message(nonce: string, overrides: Partial<Parameters<typeof createSiweMessage>[0]> = {}) {
  return createSiweMessage({
    address: account.address,
    chainId: 1,
    domain: "bum.example.com",
    uri: "https://bum.example.com",
    version: "1",
    nonce,
    issuedAt: NOW,
    expirationTime: new Date(NOW.getTime() + 10 * 60 * 1000),
    ...overrides,
  });
}

async function insertNonce(nonce: string, values: Partial<typeof authNonce.$inferInsert> = {}) {
  await db.insert(authNonce).values({
    nonce,
    createdAt: NOW,
    expiresAt: new Date(NOW.getTime() + 10 * 60 * 1000),
    issuedToIp: "203.0.113.20",
    ...values,
  });
}

async function insertMember(archived = false) {
  const [createdPerson] = await db
    .insert(person)
    .values({ kind: "member" })
    .returning({ id: person.id });
  if (!createdPerson) throw new Error("Failed to create test person");
  await db.insert(member).values({
    personId: createdPerson.id,
    displayName: "SIWE Test Member",
    orgPermission: "member",
    archivedAt: archived ? NOW : null,
  });
  await db.insert(walletIdentity).values({
    memberId: createdPerson.id,
    address: account.address.toLowerCase(),
  });
}

async function code(response: Response) {
  return ((await response.json()) as { code: string }).code;
}

describe("POST /api/auth/verify", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("atomically consumes the nonce, creates a session, and rejects replay", async () => {
    const nonce = "happyPathNonce";
    await insertNonce(nonce);
    await insertMember();
    const store = cookieStore();
    const handler = createVerifyHandler({
      now: () => NOW,
      verifySignature: async () => true,
      cookieStore: store as never,
    });

    const response = await handler(request(message(nonce)));
    expect(response.status).toBe(204);
    expect(await db.select().from(session)).toHaveLength(1);
    const [storedNonce] = await db.select().from(authNonce).where(eq(authNonce.nonce, nonce));
    expect(storedNonce?.consumedAt).toEqual(NOW);
    expect(store.set).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.stringMatching(/^[0-9a-f]{64}$/),
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: "lax" }),
    );

    const replay = await handler(request(message(nonce)));
    expect(replay.status).toBe(401);
    expect(await code(replay)).toBe("nonce_consumed");
    expect(await db.select().from(session)).toHaveLength(1);
  });

  it("returns signed auth state for a verified wallet with no member", async () => {
    const nonce = "unknownWalletNonce";
    await insertNonce(nonce);
    const store = cookieStore();
    const handler = createVerifyHandler({
      now: () => NOW,
      verifySignature: async () => true,
      cookieStore: store as never,
    });

    const response = await handler(request(message(nonce)));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "no_member" });
    const authStateCall = store.set.mock.calls.find(([name]) => name === AUTH_STATE_COOKIE_NAME);
    expect(authStateCall).toBeDefined();
    expect(decodeAuthState(authStateCall?.[1] as string, NOW)).toEqual({
      address: account.address.toLowerCase(),
      iat: NOW.getTime(),
    });
  });

  it("rejects an archived member", async () => {
    const nonce = "archivedMemberNonce";
    await insertNonce(nonce);
    await insertMember(true);
    const handler = createVerifyHandler({
      now: () => NOW,
      verifySignature: async () => true,
      cookieStore: cookieStore() as never,
    });

    const response = await handler(request(message(nonce)));
    expect(response.status).toBe(403);
    expect(await db.select().from(session)).toHaveLength(0);
  });

  it.each([
    ["domain_mismatch", "knownNonceOne", { domain: "evil.example.com" }, {}],
    ["nonce_unknown", "missingNonce", {}, {}],
    ["nonce_expired", "expiredNonce", {}, { expiresAt: new Date(NOW.getTime() - 1) }],
    ["nonce_consumed", "consumedNonce", {}, { consumedAt: NOW }],
    [
      "message_expired",
      "messageExpiredNonce",
      { expirationTime: new Date(NOW.getTime() - 60_001) },
      {},
    ],
  ] as const)("returns %s", async (expectedCode, nonce, messageOverrides, nonceOverrides) => {
    if (expectedCode !== "nonce_unknown") await insertNonce(nonce, nonceOverrides);
    const handler = createVerifyHandler({
      now: () => NOW,
      verifySignature: async () => true,
      cookieStore: cookieStore() as never,
    });

    const response = await handler(request(message(nonce, messageOverrides)));
    expect(response.status).toBe(401);
    expect(await code(response)).toBe(expectedCode);
  });

  it("returns bad_signature when verification fails", async () => {
    const nonce = "badSignatureNonce";
    await insertNonce(nonce);
    const handler = createVerifyHandler({
      now: () => NOW,
      verifySignature: async () => false,
      cookieStore: cookieStore() as never,
    });
    const response = await handler(request(message(nonce)));
    expect(await code(response)).toBe("bad_signature");
  });

  it("accepts a contract-wallet signature when the viem verifier validates it", async () => {
    const nonce = "contractWalletNonce";
    await insertNonce(nonce);
    await insertMember();
    const contractVerifier = vi.fn(async () => true);
    const handler = createVerifyHandler({
      now: () => NOW,
      verifySignature: contractVerifier,
      cookieStore: cookieStore() as never,
    });

    expect((await handler(request(message(nonce)))).status).toBe(204);
    expect(contractVerifier).toHaveBeenCalledWith(
      expect.objectContaining({ address: account.address.toLowerCase() }),
    );
  });
});
