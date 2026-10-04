import { db } from "@/db/client";
import {
  accessRequest,
  activity,
  authNonce,
  member,
  person,
  session,
  walletIdentity,
} from "@/db/schema";
import { approveAccessRequest, denyAccessRequest } from "@/lib/auth/access-request";
import { createAccessRequestHandler } from "@/lib/auth/access-request-submit";
import { AUTH_STATE_TTL_MS, decodeAuthState, encodeAuthState } from "@/lib/auth/state-cookie";
import { createVerifyHandler } from "@/lib/auth/verify";
import { eq } from "drizzle-orm";
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const NOW = new Date("2026-09-09T12:00:00Z");
const account = privateKeyToAccount(
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
);
const address = account.address.toLowerCase();
const signedState = encodeAuthState({ address, iat: NOW.getTime() });

function request(displayName = "New Member", contact = "member@example.com", message = "Join CRM") {
  const body = new FormData();
  body.set("displayName", displayName);
  body.set("contact", contact);
  body.set("message", message);
  return new Request("https://bum.example.com/api/auth/access-request", {
    method: "POST",
    headers: {
      host: "bum.example.com",
      origin: "https://bum.example.com",
      "x-forwarded-for": "203.0.113.20",
    },
    body,
  });
}

async function createAdmin(permission: "administrator" | "member" = "administrator") {
  const [created] = await db.insert(person).values({ kind: "member" }).returning({ id: person.id });
  if (!created) throw new Error("Failed to create admin");
  await db
    .insert(member)
    .values({ personId: created.id, displayName: "Admin", orgPermission: permission });
  return created.id;
}

describe("access requests", () => {
  beforeEach(async () => resetDb());

  it("rejects missing, tampered, expired, and future auth states", async () => {
    for (const value of [
      null,
      `${signedState}x`,
      encodeAuthState({ address, iat: NOW.getTime() - AUTH_STATE_TTL_MS }),
      encodeAuthState({ address, iat: NOW.getTime() + 1 }),
    ]) {
      const handler = createAccessRequestHandler({
        now: () => NOW,
        getAuthState: async () => value,
      });
      expect((await handler(request())).status).toBe(401);
    }
    expect(decodeAuthState(signedState, NOW)).toEqual({ address, iat: NOW.getTime() });
    expect(await db.select().from(accessRequest)).toHaveLength(0);
  });

  it("updates a repeat request and writes request activity without creating a session", async () => {
    const handler = createAccessRequestHandler({
      now: () => NOW,
      getAuthState: async () => signedState,
    });
    expect((await handler(request())).status).toBe(303);
    expect((await handler(request("Updated Name", "new@example.com", "Updated"))).status).toBe(303);
    const rows = await db.select().from(accessRequest);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      address,
      displayName: "Updated Name",
      contact: "new@example.com",
      message: "Updated",
      status: "pending",
    });
    expect(
      await db.select().from(activity).where(eq(activity.verb, "requested_access")),
    ).toHaveLength(2);
    expect(await db.select().from(session)).toHaveLength(0);
  });

  it("approves into a sign-in eligible member and preserves a denied request", async () => {
    const handler = createAccessRequestHandler({
      now: () => NOW,
      getAuthState: async () => signedState,
    });
    await handler(request());
    const [submitted] = await db.select().from(accessRequest);
    if (!submitted) throw new Error("Missing access request");
    const nonAdmin = await createAdmin("member");
    await expect(approveAccessRequest(submitted.id, nonAdmin, NOW)).rejects.toMatchObject({
      code: "forbidden",
    });
    const admin = await createAdmin();
    const createdId = await approveAccessRequest(submitted.id, admin, NOW);
    expect(await db.select().from(member).where(eq(member.personId, createdId))).toMatchObject([
      { displayName: "New Member", orgPermission: "member" },
    ]);
    expect(
      await db.select().from(walletIdentity).where(eq(walletIdentity.address, address)),
    ).toMatchObject([{ memberId: createdId }]);
    expect(
      (await db.select().from(accessRequest).where(eq(accessRequest.id, submitted.id)))[0],
    ).toMatchObject({ status: "approved", decidedBy: admin, decidedAt: NOW });

    await db.insert(authNonce).values({
      nonce: "approvedWalletNonce",
      createdAt: NOW,
      expiresAt: new Date(NOW.getTime() + 600_000),
      issuedToIp: "203.0.113.20",
    });
    const siwe = createSiweMessage({
      address: account.address,
      chainId: 1,
      domain: "bum.example.com",
      uri: "https://bum.example.com",
      version: "1",
      nonce: "approvedWalletNonce",
      issuedAt: NOW,
      expirationTime: new Date(NOW.getTime() + 600_000),
    });
    const verify = createVerifyHandler({
      now: () => NOW,
      verifySignature: async () => true,
      cookieStore: { set: vi.fn() } as never,
    });
    const response = await verify(
      new Request("https://bum.example.com/api/auth/verify", {
        method: "POST",
        headers: {
          host: "bum.example.com",
          origin: "https://bum.example.com",
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.20",
        },
        body: JSON.stringify({ message: siwe, signature: `0x${"ab".repeat(65)}` }),
      }),
    );
    expect(response.status).toBe(204);
    expect(await db.select().from(session)).toHaveLength(1);

    const secondAddress = "0x1111111111111111111111111111111111111111";
    const secondState = encodeAuthState({ address: secondAddress, iat: NOW.getTime() });
    await createAccessRequestHandler({ now: () => NOW, getAuthState: async () => secondState })(
      request(),
    );
    const [second] = await db
      .select()
      .from(accessRequest)
      .where(eq(accessRequest.address, secondAddress));
    if (!second) throw new Error("Missing second request");
    await denyAccessRequest(second.id, admin, NOW);
    expect(
      (await db.select().from(accessRequest).where(eq(accessRequest.id, second.id)))[0],
    ).toMatchObject({ status: "denied", decidedBy: admin });
  });
});
