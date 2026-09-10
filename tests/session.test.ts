import { db } from "@/db/client";
import { member, person, session, walletIdentity } from "@/db/schema";
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TTL_MS,
  SESSION_REFRESH_INTERVAL_MS,
  createSession,
  resolveSession,
  revokeAllForMember,
  revokeForWalletIdentity,
} from "@/lib/auth/session";
import { OriginMismatchError, assertSameOrigin } from "@/lib/http/origin";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const ADDRESS = "0x3333333333333333333333333333333333333333";

async function insertIdentity() {
  const [createdPerson] = await db
    .insert(person)
    .values({ kind: "member" })
    .returning({ id: person.id });
  if (!createdPerson) throw new Error("Failed to create test person");
  await db.insert(member).values({
    personId: createdPerson.id,
    displayName: "Session Test Member",
    orgPermission: "member",
  });
  const [wallet] = await db
    .insert(walletIdentity)
    .values({ memberId: createdPerson.id, address: ADDRESS })
    .returning({ id: walletIdentity.id });
  if (!wallet) throw new Error("Failed to create test wallet");
  return { memberId: createdPerson.id, walletIdentityId: wallet.id };
}

async function insertRawSession(
  identity: Awaited<ReturnType<typeof insertIdentity>>,
  values: Partial<typeof session.$inferInsert> = {},
) {
  const now = new Date();
  const [created] = await db
    .insert(session)
    .values({
      id: "a".repeat(64),
      ...identity,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
      ...values,
    })
    .returning();
  if (!created) throw new Error("Failed to create test session");
  return created;
}

describe("session lifecycle", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("creates a 256-bit session and writes the hardened cookie", async () => {
    const identity = await insertIdentity();
    const set = vi.fn();
    const now = new Date("2026-09-09T12:00:00Z");

    const created = await createSession(identity.memberId, identity.walletIdentityId, "Vitest", {
      cookieStore: { set } as never,
      now,
    });

    expect(created.id).toMatch(/^[0-9a-f]{64}$/);
    expect(set).toHaveBeenCalledWith(SESSION_COOKIE_NAME, created.id, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
    });
  });

  it("returns null for expired, absolutely capped, and archived-member sessions without deleting", async () => {
    const identity = await insertIdentity();
    const now = new Date();
    const expired = await insertRawSession(identity, {
      expiresAt: new Date(now.getTime() - 1),
    });
    expect(await resolveSession(expired.id, now)).toBeNull();

    await db.delete(session);
    const capped = await insertRawSession(identity, {
      createdAt: new Date(now.getTime() - SESSION_ABSOLUTE_TTL_MS - 1),
    });
    expect(await resolveSession(capped.id, now)).toBeNull();

    await db.delete(session);
    const archived = await insertRawSession(identity);
    await db.update(member).set({ archivedAt: now }).where(eq(member.personId, identity.memberId));
    expect(await resolveSession(archived.id, now)).toBeNull();

    const remaining = await db.select({ id: session.id }).from(session);
    expect(remaining).toEqual([{ id: archived.id }]);
  });

  it("renews only after the 24-hour write throttle", async () => {
    const identity = await insertIdentity();
    const base = new Date("2026-09-01T12:00:00Z");
    const created = await insertRawSession(identity, {
      createdAt: base,
      lastSeenAt: base,
      expiresAt: new Date(base.getTime() + SESSION_IDLE_TTL_MS),
    });

    const beforeThreshold = new Date(base.getTime() + SESSION_REFRESH_INTERVAL_MS - 1);
    const unchanged = await resolveSession(created.id, beforeThreshold);
    expect(unchanged?.lastSeenAt).toEqual(base);

    const afterThreshold = new Date(base.getTime() + SESSION_REFRESH_INTERVAL_MS + 1);
    const renewed = await resolveSession(created.id, afterThreshold);
    expect(renewed?.lastSeenAt).toEqual(afterThreshold);
    expect(renewed?.expiresAt).toEqual(new Date(afterThreshold.getTime() + SESSION_IDLE_TTL_MS));
  });

  it("revokes sessions by member or wallet identity", async () => {
    const identity = await insertIdentity();
    await insertRawSession(identity);

    await revokeForWalletIdentity(identity.walletIdentityId);
    expect(await db.select().from(session)).toHaveLength(0);

    await insertRawSession(identity);
    await revokeAllForMember(identity.memberId);
    expect(await db.select().from(session)).toHaveLength(0);
  });
});

describe("Origin validation", () => {
  it("accepts a matching Origin and Host", () => {
    const request = new Request("https://bum.example.com/api/auth/logout", {
      headers: { host: "bum.example.com", origin: "https://bum.example.com" },
    });
    expect(() => assertSameOrigin(request)).not.toThrow();
  });

  it("rejects foreign, missing, and malformed Origins", () => {
    const foreign = new Request("https://bum.example.com/api/auth/logout", {
      headers: { host: "bum.example.com", origin: "https://evil.example.com" },
    });
    const missing = new Request("https://bum.example.com/api/auth/logout", {
      headers: { host: "bum.example.com" },
    });
    const malformed = new Request("https://bum.example.com/api/auth/logout", {
      headers: { host: "bum.example.com", origin: "not a URL" },
    });

    expect(() => assertSameOrigin(foreign)).toThrow(OriginMismatchError);
    expect(() => assertSameOrigin(missing)).toThrow(OriginMismatchError);
    expect(() => assertSameOrigin(malformed)).toThrow(OriginMismatchError);
  });
});
