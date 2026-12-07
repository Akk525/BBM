import { POST as updateTeamAccess } from "@/app/api/admin/team-memberships/route";
import { db } from "@/db/client";
import {
  activity,
  projectMembership,
  projectMembershipPeriod,
  projectRolePeriod,
  session,
  team,
  teamMembership,
  teamMembershipPeriod,
  teamRolePeriod,
  walletIdentity,
} from "@/db/schema";
import { SESSION_IDLE_TTL_MS } from "@/lib/auth/session";
import { setTeamAccess } from "@/lib/authz/team-admin";
import * as capture from "@/lib/progression/capture";
import { seedStage2Fixture } from "@/lib/testing/stage2-fixture";
import { saveProject, saveTeam, setProjectMember } from "@/lib/workspace/service";
import { and, asc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson, assertHistoryMatchesLive } from "./helpers/progression";

const mocks = vi.hoisted(() => ({ cookies: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));

async function teamRoles(memberId: string, teamId: string) {
  return db
    .select({
      role: teamRolePeriod.role,
      startPrecision: teamRolePeriod.startPrecision,
      startAt: sql<string>`${teamRolePeriod.startAt}::text`,
      endState: teamRolePeriod.endState,
      endAt: sql<string>`${teamRolePeriod.endAt}::text`,
      source: teamRolePeriod.source,
      membershipPeriodId: teamRolePeriod.membershipPeriodId,
    })
    .from(teamRolePeriod)
    .where(and(eq(teamRolePeriod.memberId, memberId), eq(teamRolePeriod.teamId, teamId)))
    .orderBy(asc(teamRolePeriod.startAt));
}

describe("Slice 05 transactional history capture", () => {
  let admin: string;
  let target: string;
  let teamId: string;
  beforeEach(async () => {
    await resetDb();
    vi.restoreAllMocks();
    admin = await addPerson("Admin", "administrator");
    target = await addPerson("Target");
    teamId = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
  });

  it("writers 4 and 5 (Stage 2 vertical access): add, no-op, role change, delete, re-add", async () => {
    await setTeamAccess(admin, target, teamId, "member");
    await assertHistoryMatchesLive();
    await setTeamAccess(admin, target, teamId, "member"); // no-op upsert
    await setTeamAccess(admin, target, teamId, "lead");
    await setTeamAccess(admin, target, teamId, "lead"); // no-op
    await assertHistoryMatchesLive();
    await setTeamAccess(admin, target, teamId, null);
    await assertHistoryMatchesLive();
    // Stage 2 physical delete is preserved.
    expect(await db.select().from(teamMembership)).toEqual([]);
    await setTeamAccess(admin, target, teamId, "member");
    await assertHistoryMatchesLive();

    const periods = await db
      .select()
      .from(teamMembershipPeriod)
      .orderBy(asc(teamMembershipPeriod.startAt));
    expect(periods.map((p) => [p.startPrecision, p.endState, p.source, p.recordedBy])).toEqual([
      ["instant", "ended", "live", admin],
      ["instant", "ongoing", "live", admin],
    ]);
    const roles = await teamRoles(target, teamId);
    expect(roles.map((r) => [r.role, r.endState])).toEqual([
      ["member", "ended"],
      ["lead", "ended"],
      ["member", "ongoing"],
    ]);
    // One effective timestamp closes the predecessor and opens the successor.
    expect(roles[0]?.endAt).toBe(roles[1]?.startAt);
    expect(roles[0]?.membershipPeriodId).toBe(roles[1]?.membershipPeriodId);
    expect(roles[2]?.membershipPeriodId).not.toBe(roles[1]?.membershipPeriodId);
    // Vertical access changes are audited with identifiers and role codes only.
    const audits = await db
      .select()
      .from(activity)
      .where(eq(activity.verb, "history.team.membership_changed"));
    expect(audits).toHaveLength(4);
    expect(audits.every((a) => a.subjectType === "member" && a.subjectId === target)).toBe(true);
  });

  it("same-second role changes keep distinct, non-zero-length intervals", async () => {
    await setTeamAccess(admin, target, teamId, "member");
    for (const role of ["lead", "member", "lead", "member"] as const)
      await setTeamAccess(admin, target, teamId, role);
    const roles = await teamRoles(target, teamId);
    expect(roles).toHaveLength(5);
    for (let i = 0; i < roles.length - 1; i++) {
      expect(roles[i]?.endAt).toBe(roles[i + 1]?.startAt);
      const { startAt, endAt } = roles[i] ?? {};
      expect(Boolean(startAt && endAt && startAt < endAt)).toBe(true);
    }
    await assertHistoryMatchesLive();
  });

  it("the real Stage 2 HTTP route captures history", async () => {
    const [wallet] = await db
      .insert(walletIdentity)
      .values({ memberId: admin, address: `0x${"a".repeat(40)}` })
      .returning();
    const sessionId = "b".repeat(64);
    const now = new Date();
    await db.insert(session).values({
      id: sessionId,
      memberId: admin,
      walletIdentityId: wallet?.id ?? "",
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
    });
    mocks.cookies.mockResolvedValue({ get: () => ({ value: sessionId }) });
    const response = await updateTeamAccess(
      new Request("https://bum.example.com/api/admin/team-memberships", {
        method: "POST",
        headers: {
          host: "bum.example.com",
          origin: "https://bum.example.com",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ memberId: target, teamId, role: "lead" }),
      }),
    );
    expect(response.status).toBeLessThan(400);
    expect((await teamRoles(target, teamId)).map((r) => r.role)).toEqual(["lead"]);
    await assertHistoryMatchesLive();
  });

  it("rolls the membership write back when capture fails", async () => {
    vi.spyOn(capture, "captureTeamMembershipChange").mockRejectedValueOnce(
      new Error("capture down"),
    );
    await expect(setTeamAccess(admin, target, teamId, "member")).rejects.toThrow("capture down");
    expect(await db.select().from(teamMembership)).toEqual([]);
    expect(await db.select().from(teamMembershipPeriod)).toEqual([]);
  });

  it("writers 1, 2 and 3 (projects): create lead, add, role change, no-op, remove, re-add", async () => {
    const projectId = await saveProject(admin, {
      name: "History project",
      description: "",
      teamId,
      type: "research",
      status: "active",
      dueDate: "",
    });
    await assertHistoryMatchesLive();
    const leadRoles = await db
      .select()
      .from(projectRolePeriod)
      .where(eq(projectRolePeriod.memberId, admin));
    expect(leadRoles.map((r) => [r.role, r.startPrecision, r.source])).toEqual([
      ["lead", "instant", "live"],
    ]);
    await setProjectMember(admin, projectId, target, "viewer");
    await setProjectMember(admin, projectId, target, "contributor");
    await setProjectMember(admin, projectId, target, "contributor");
    await assertHistoryMatchesLive();
    await setProjectMember(admin, projectId, target, "none");
    expect(
      await db.select().from(projectMembership).where(eq(projectMembership.memberId, target)),
    ).toEqual([]);
    await assertHistoryMatchesLive();
    await setProjectMember(admin, projectId, target, "viewer");
    await assertHistoryMatchesLive();
    const periods = await db
      .select()
      .from(projectMembershipPeriod)
      .where(eq(projectMembershipPeriod.memberId, target));
    expect(periods).toHaveLength(2);
    const roles = await db
      .select({ role: projectRolePeriod.role, endState: projectRolePeriod.endState })
      .from(projectRolePeriod)
      .where(eq(projectRolePeriod.memberId, target))
      .orderBy(asc(projectRolePeriod.startAt));
    expect(roles).toEqual([
      { role: "viewer", endState: "ended" },
      { role: "contributor", endState: "ended" },
      { role: "viewer", endState: "ongoing" },
    ]);
  });

  it("rolls a project membership write back when capture fails", async () => {
    const projectId = await saveProject(admin, {
      name: "Rollback project",
      description: "",
      teamId,
      type: "research",
      status: "active",
      dueDate: "",
    });
    vi.spyOn(capture, "captureProjectMembershipChange").mockRejectedValueOnce(
      new Error("capture down"),
    );
    await expect(setProjectMember(admin, projectId, target, "viewer")).rejects.toThrow(
      "capture down",
    );
    expect(
      await db.select().from(projectMembership).where(eq(projectMembership.memberId, target)),
    ).toEqual([]);
    await assertHistoryMatchesLive();
  });

  it("writer 6 (seed) captures only newly inserted memberships and is idempotent", async () => {
    await saveTeam(admin, { name: "Development", slug: "development", description: "" });
    await saveTeam(admin, {
      name: "Operations",
      slug: "operations-partnerships",
      description: "",
    });
    await db.transaction((tx) => seedStage2Fixture(tx));
    await db.transaction((tx) => seedStage2Fixture(tx));
    expect(await db.select().from(teamMembershipPeriod)).toHaveLength(2);
    expect((await db.select().from(teamMembershipPeriod)).every((p) => p.recordedBy === null)).toBe(
      true,
    );
    await assertHistoryMatchesLive();
  });

  it("self-heals a live row written outside the supported writers without fabricating its start", async () => {
    await db.insert(teamMembership).values({ memberId: target, teamId, role: "member" });
    await setTeamAccess(admin, target, teamId, "lead");
    const [period] = await db.select().from(teamMembershipPeriod);
    expect(period?.startPrecision).toBe("unknown");
    expect(period?.source).toBe("live");
    expect((await teamRoles(target, teamId)).map((r) => [r.role, r.startPrecision])).toEqual([
      ["lead", "instant"],
    ]);
    await assertHistoryMatchesLive();
  });
});
