import { db } from "@/db/client";
import {
  accessRequest,
  authNonce,
  member,
  person,
  rateLimitWindow,
  session,
  walletIdentity,
} from "@/db/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

const ADDRESS = "0x2222222222222222222222222222222222222222";

async function insertMemberWithWallet() {
  const [createdPerson] = await db
    .insert(person)
    .values({ kind: "member" })
    .returning({ id: person.id });
  if (!createdPerson) throw new Error("Failed to create test person");

  await db.insert(member).values({
    personId: createdPerson.id,
    displayName: "Auth Test Member",
    orgPermission: "member",
  });
  const [wallet] = await db
    .insert(walletIdentity)
    .values({ memberId: createdPerson.id, address: ADDRESS })
    .returning({ id: walletIdentity.id });
  if (!wallet) throw new Error("Failed to create test wallet");

  return { memberId: createdPerson.id, walletIdentityId: wallet.id };
}

describe("auth schema", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("stores sessions tied to both a member and the authenticating wallet", async () => {
    const identity = await insertMemberWithWallet();
    const expiresAt = new Date(Date.now() + 60_000);
    const id = "a".repeat(64);

    const [created] = await db
      .insert(session)
      .values({ id, ...identity, expiresAt, userAgent: "Vitest" })
      .returning();

    expect(created).toMatchObject({ id, ...identity, userAgent: "Vitest" });
  });

  it("tracks nonce consumption and rejects a duplicate nonce", async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    await db.insert(authNonce).values({ nonce: "test-nonce", expiresAt, issuedToIp: "127.0.0.1" });

    await expect(
      db.insert(authNonce).values({ nonce: "test-nonce", expiresAt, issuedToIp: "127.0.0.2" }),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("defaults access requests to pending and keeps addresses unique", async () => {
    const values = {
      address: ADDRESS,
      displayName: "Requesting Member",
      contact: "requester@example.com",
      message: "Please grant access.",
    };
    const [created] = await db.insert(accessRequest).values(values).returning();

    expect(created?.status).toBe("pending");
    await expect(db.insert(accessRequest).values(values)).rejects.toMatchObject({ code: "23505" });
  });

  it("upserts a fixed rate-limit window by route and subject", async () => {
    const windowStart = new Date();
    const expiresAt = new Date(windowStart.getTime() + 60_000);
    const key = { route: "/api/auth/nonce", subject: "ip:127.0.0.1" };

    await db.insert(rateLimitWindow).values({ ...key, windowStart, expiresAt });
    const [updated] = await db
      .insert(rateLimitWindow)
      .values({ ...key, windowStart, expiresAt })
      .onConflictDoUpdate({
        target: [rateLimitWindow.route, rateLimitWindow.subject],
        set: { count: 2 },
      })
      .returning();

    expect(updated?.count).toBe(2);
  });
});
