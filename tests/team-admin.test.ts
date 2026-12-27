import AccessPage from "@/app/admin/access/page";
import { POST as updateTeamAccess } from "@/app/api/admin/team-memberships/route";
import { db } from "@/db/client";
import { member, person, session, team, teamMembership, walletIdentity } from "@/db/schema";
import { SESSION_IDLE_TTL_MS } from "@/lib/auth/session";
import { authorizeCrm } from "@/lib/authz/policy";
import { TeamAdminError, listTeamAccess, setTeamAccess } from "@/lib/authz/team-admin";
import { and, eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const mocks = vi.hoisted(() => ({ cookies: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));

let nextFixture = 1;

async function createMember(
  displayName: string,
  orgPermission: "administrator" | "member" = "member",
) {
  const fixture = nextFixture++;
  const [created] = await db.insert(person).values({ kind: "member" }).returning({ id: person.id });
  if (!created) throw new Error("Missing person fixture");
  await db.insert(member).values({ personId: created.id, displayName, orgPermission });
  const [wallet] = await db
    .insert(walletIdentity)
    .values({
      memberId: created.id,
      address: `0x${fixture.toString(16).padStart(40, "0")}`,
    })
    .returning({ id: walletIdentity.id });
  if (!wallet) throw new Error("Missing wallet fixture");
  const now = new Date();
  const sessionId = fixture.toString(16).repeat(64);
  await db.insert(session).values({
    id: sessionId,
    memberId: created.id,
    walletIdentityId: wallet.id,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
  });
  return { memberId: created.id, sessionId };
}

function request(
  memberId: string,
  teamId: string,
  role: string,
  origin = "https://bum.example.com",
) {
  return new Request("https://bum.example.com/api/admin/team-memberships", {
    method: "POST",
    headers: {
      host: "bum.example.com",
      origin,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ memberId, teamId, role }),
  });
}

function signedIn(sessionId: string | null) {
  mocks.cookies.mockResolvedValue({
    get: vi.fn(() => (sessionId ? { value: sessionId } : undefined)),
    set: vi.fn(),
  });
}

describe("administrator team access", () => {
  beforeEach(async () => {
    await resetDb();
    nextFixture = 1;
    mocks.cookies.mockReset();
  });

  it("grants, promotes, and revokes Operations access without changing another team", async () => {
    const admin = await createMember("Admin", "administrator");
    const target = await createMember("Partner lead");
    const [operations, development] = await db
      .insert(team)
      .values([
        { name: "Operations / Partnerships", slug: "operations-partnerships" },
        { name: "Development", slug: "development" },
      ])
      .returning();
    if (!operations || !development) throw new Error("Missing team fixtures");
    await db.insert(teamMembership).values({
      memberId: target.memberId,
      teamId: development.id,
      role: "member",
    });

    await setTeamAccess(admin.memberId, target.memberId, operations.id, "member");
    expect(await authorizeCrm(target.memberId, "read")).toBe(true);
    expect(await authorizeCrm(target.memberId, "write")).toBe(false);

    await setTeamAccess(admin.memberId, target.memberId, operations.id, "lead");
    expect(await authorizeCrm(target.memberId, "write")).toBe(true);
    const directory = await listTeamAccess(admin.memberId);
    expect(directory.members).toHaveLength(2);
    expect(directory.members.find((entry) => entry.id === target.memberId)?.wallets).toEqual([
      "0x0000000000000000000000000000000000000002",
    ]);
    await expect(listTeamAccess(target.memberId)).rejects.toMatchObject({ code: "forbidden" });

    await setTeamAccess(admin.memberId, target.memberId, operations.id, null);
    expect(await authorizeCrm(target.memberId, "read")).toBe(false);
    const remaining = await db
      .select()
      .from(teamMembership)
      .where(eq(teamMembership.memberId, target.memberId));
    expect(remaining).toMatchObject([{ teamId: development.id, role: "member" }]);
  });

  it("denies non-admin writes and treats archived or missing targets as not found", async () => {
    const admin = await createMember("Admin", "administrator");
    const outsider = await createMember("Developer");
    const target = await createMember("Former member");
    const [operations] = await db
      .insert(team)
      .values({ name: "Operations / Partnerships", slug: "operations-partnerships" })
      .returning();
    if (!operations) throw new Error("Missing operations team fixture");

    await expect(
      setTeamAccess(outsider.memberId, target.memberId, operations.id, "lead"),
    ).rejects.toMatchObject({ code: "forbidden", status: 403 });
    await db
      .update(member)
      .set({ archivedAt: new Date() })
      .where(eq(member.personId, target.memberId));
    await expect(
      setTeamAccess(admin.memberId, target.memberId, operations.id, "member"),
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
    await expect(
      setTeamAccess(
        admin.memberId,
        "00000000-0000-4000-8000-000000000099",
        operations.id,
        "member",
      ),
    ).rejects.toBeInstanceOf(TeamAdminError);
    expect(await authorizeCrm(target.memberId, "read")).toBe(false);
  });

  it("returns 401, 403, 404, and 303 from the form endpoint", async () => {
    const admin = await createMember("Admin", "administrator");
    const outsider = await createMember("Developer");
    const target = await createMember("Target");
    const [operations] = await db
      .insert(team)
      .values({ name: "Operations / Partnerships", slug: "operations-partnerships" })
      .returning();
    if (!operations) throw new Error("Missing operations team fixture");

    signedIn(null);
    expect((await updateTeamAccess(request(target.memberId, operations.id, "lead"))).status).toBe(
      401,
    );

    signedIn(outsider.sessionId);
    expect((await updateTeamAccess(request(target.memberId, operations.id, "lead"))).status).toBe(
      403,
    );

    signedIn(admin.sessionId);
    expect((await updateTeamAccess(request("invalid-id", operations.id, "lead"))).status).toBe(400);
    expect(
      (
        await updateTeamAccess(
          request(target.memberId, operations.id, "lead", "https://evil.example.com"),
        )
      ).status,
    ).toBe(403);
    expect(
      (await updateTeamAccess(request(target.memberId, operations.id, "invalid"))).status,
    ).toBe(400);
    expect(
      (
        await updateTeamAccess(
          request("00000000-0000-4000-8000-000000000099", operations.id, "lead"),
        )
      ).status,
    ).toBe(404);

    const success = await updateTeamAccess(request(target.memberId, operations.id, "lead"));
    expect(success.status).toBe(303);
    expect(success.headers.get("location")).toBe("https://bum.example.com/admin/access");
    const [membership] = await db
      .select()
      .from(teamMembership)
      .where(
        and(eq(teamMembership.memberId, target.memberId), eq(teamMembership.teamId, operations.id)),
      );
    expect(membership?.role).toBe("lead");
  });
});

describe("trimmed Admin", () => {
  beforeEach(async () => {
    await resetDb();
    nextFixture = 1;
    mocks.cookies.mockReset();
  });

  it("shows the admin sections and no separate verticals summary", async () => {
    const admin = await createMember("Admin", "administrator");
    signedIn(admin.sessionId);
    const html = renderToStaticMarkup(await AccessPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('href="/admin/access"');
    expect(html).toContain('href="/admin/requests"');
    expect(html).toContain('href="/admin/positions"');
    expect(html).toContain('href="/admin/access-review"');
    expect(html).not.toContain("Verticals &amp; Access");
    expect(html).not.toContain("Membership report");
    expect(html).toContain("Only organization administrators can make these changes.");
  });
});
