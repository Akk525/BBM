import { POST as logoutAll } from "@/app/api/auth/logout-all/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { db } from "@/db/client";
import { member, person, session, walletIdentity } from "@/db/schema";
import { SESSION_COOKIE_NAME, SESSION_IDLE_TTL_MS } from "@/lib/auth/session";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const mocks = vi.hoisted(() => ({ cookies: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: mocks.cookies }));

async function insertIdentityAndSessions(count: number) {
  const [createdPerson] = await db
    .insert(person)
    .values({ kind: "member" })
    .returning({ id: person.id });
  if (!createdPerson) throw new Error("Failed to create test person");
  await db.insert(member).values({
    personId: createdPerson.id,
    displayName: "Logout Test Member",
    orgPermission: "member",
  });
  const [wallet] = await db
    .insert(walletIdentity)
    .values({
      memberId: createdPerson.id,
      address: "0x4444444444444444444444444444444444444444",
    })
    .returning({ id: walletIdentity.id });
  if (!wallet) throw new Error("Failed to create test wallet");

  const now = new Date();
  const ids = Array.from({ length: count }, (_, index) => `${index + 1}`.repeat(64));
  await db.insert(session).values(
    ids.map((id) => ({
      id,
      memberId: createdPerson.id,
      walletIdentityId: wallet.id,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
    })),
  );
  return ids;
}

function request(origin = "https://bum.example.com") {
  return new Request("https://bum.example.com/api/auth/logout", {
    method: "POST",
    headers: { host: "bum.example.com", origin },
  });
}

describe("logout routes", () => {
  beforeEach(async () => {
    await resetDb();
    mocks.cookies.mockReset();
  });

  it("logout deletes only the current session and clears its cookie", async () => {
    const [currentId] = await insertIdentityAndSessions(2);
    const cookieStore = {
      get: vi.fn(() => ({ value: currentId })),
      delete: vi.fn(),
      set: vi.fn(),
    };
    mocks.cookies.mockResolvedValue(cookieStore);

    const response = await logout(request());

    expect(response.status).toBe(204);
    expect(await db.select().from(session)).toHaveLength(1);
    expect(cookieStore.delete).toHaveBeenCalledWith(SESSION_COOKIE_NAME);
  });

  it("logout-all deletes every session for the current member", async () => {
    const [currentId] = await insertIdentityAndSessions(2);
    const cookieStore = {
      get: vi.fn(() => ({ value: currentId })),
      delete: vi.fn(),
      set: vi.fn(),
    };
    mocks.cookies.mockResolvedValue(cookieStore);

    const response = await logoutAll(request());

    expect(response.status).toBe(204);
    expect(await db.select().from(session)).toHaveLength(0);
    expect(cookieStore.delete).toHaveBeenCalledWith(SESSION_COOKIE_NAME);
  });

  it("rejects a foreign Origin without deleting a session", async () => {
    const [currentId] = await insertIdentityAndSessions(1);
    mocks.cookies.mockResolvedValue({
      get: vi.fn(() => ({ value: currentId })),
      delete: vi.fn(),
      set: vi.fn(),
    });

    const response = await logout(request("https://evil.example.com"));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ code: "origin_mismatch" });
    expect(await db.select().from(session)).toHaveLength(1);
  });
});
