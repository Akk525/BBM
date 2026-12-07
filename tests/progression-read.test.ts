import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { projectMembership } from "@/db/schema";
import * as policy from "@/lib/authz/policy";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { archiveMember } from "@/lib/progression/archival";
import { ProgressionFilterError } from "@/lib/progression/errors";
import { recordLifecycleTransition, setMemberProfile } from "@/lib/progression/lifecycle";
import { createPosition, recordAppointment } from "@/lib/progression/positions";
import {
  getMemberProfile,
  getPositionHistory,
  listMembers,
  listPositions,
} from "@/lib/progression/read";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import {
  WorkspaceAccessError,
  saveProject,
  saveTeam,
  setProjectMember,
} from "@/lib/workspace/service";
import { and, eq } from "drizzle-orm";
import { Pool } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

let admin: string;
let leader: string;
let opsLead: string;
let plain: string;
let target: string;
let viewer: string;
let former: string;
let secretProject: string;
let sharedProject: string;
let positionId: string;

const SECRET = "Confidential acquisition project";

beforeEach(async () => {
  await resetDb();
  vi.restoreAllMocks();
  admin = await addPerson("Admin", "administrator");
  leader = await addPerson("Leader", "leadership");
  opsLead = await addPerson("Ops lead");
  plain = await addPerson("Plain");
  target = await addPerson("Target");
  viewer = await addPerson("Project viewer");
  former = await addPerson("Former president");
  const research = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
  const ops = await saveTeam(admin, {
    name: "Operations",
    slug: "operations-partnerships",
    description: "",
  });
  await setTeamAccess(admin, opsLead, ops, "lead");
  await setTeamAccess(admin, target, research, "member");
  const project = (name: string) =>
    saveProject(admin, {
      name,
      description: "",
      teamId: research,
      type: "research",
      status: "active",
      dueDate: "",
    });
  secretProject = await project(SECRET);
  sharedProject = await project("Shared project");
  await setProjectMember(admin, secretProject, target, "contributor");
  await setProjectMember(admin, sharedProject, target, "contributor");
  await setProjectMember(admin, sharedProject, viewer, "viewer");
  await recordLifecycleTransition(admin, {
    memberId: target,
    stage: "inactive",
    effectivePrecision: "semester",
    effectiveYear: "2026",
    effectiveSeason: "spring",
  });
  await setMemberProfile(admin, {
    memberId: target,
    cohortYear: "2023",
    cohortSeason: "fall",
    graduationYear: "2027",
    graduationSeason: "spring",
  });
  positionId = await createPosition(admin, { title: "President", seatLimit: "1" });
  await recordAppointment(admin, {
    positionId,
    memberId: former,
    startPrecision: "semester",
    startYear: "2023",
    startSeason: "fall",
    endState: "ended",
    endPrecision: "semester",
    endYear: "2024",
    endSeason: "fall",
  });
  await archiveMember(admin, former);
});

describe("Slice 05 permission-aware reads", () => {
  it("applies the persona matrix to personal, account and project sections", async () => {
    const cases: [string, string, { personal: boolean; account: boolean; projects: string[] }][] = [
      ["admin", admin, { personal: true, account: true, projects: [SECRET, "Shared project"] }],
      [
        "leadership",
        leader,
        { personal: true, account: false, projects: [SECRET, "Shared project"] },
      ],
      ["self", target, { personal: true, account: false, projects: [SECRET, "Shared project"] }],
      ["operations lead", opsLead, { personal: false, account: false, projects: [] }],
      ["plain member", plain, { personal: false, account: false, projects: [] }],
      ["project viewer", viewer, { personal: false, account: false, projects: ["Shared project"] }],
    ];
    for (const [label, actor, expected] of cases) {
      const profile = await getMemberProfile(actor, target);
      expect(Object.keys(profile).includes("personal"), label).toBe(expected.personal);
      expect(Object.keys(profile).includes("account"), label).toBe(expected.account);
      expect(profile.projectHistory.map((entry) => entry.projectName).sort(), label).toEqual(
        [...expected.projects].sort(),
      );
      // Organizational vertical history is visible to every active member.
      expect(
        profile.verticalHistory.map((entry) => entry.teamName),
        label,
      ).toEqual(["Research"]);
      const serialized = JSON.stringify(profile);
      if (!expected.projects.includes(SECRET)) {
        expect(serialized, label).not.toContain(SECRET);
        expect(serialized, label).not.toContain(secretProject);
      }
      if (!expected.personal) {
        expect(serialized, label).not.toMatch(/inactive|2027|cohort|graduation/i);
      }
    }
    const self = await getMemberProfile(target, target);
    expect(self.personal?.lifecycle.map((entry) => entry.stage)).toEqual(["inactive"]);
    expect(self.personal?.expectedGraduation).toEqual({ year: 2027, season: "spring" });
  });

  it("denies archived and unknown viewers, and 404s unknown members", async () => {
    await expect(getMemberProfile(former, target)).rejects.toBeInstanceOf(WorkspaceAccessError);
    await expect(getMemberProfile(randomUUID(), target)).rejects.toBeInstanceOf(
      WorkspaceAccessError,
    );
    await expect(getMemberProfile(plain, randomUUID())).rejects.toBeInstanceOf(
      WorkspaceAccessError,
    );
    await expect(getMemberProfile(plain, "not-a-uuid")).rejects.toBeInstanceOf(
      WorkspaceAccessError,
    );
    await expect(listMembers(former)).rejects.toBeInstanceOf(WorkspaceAccessError);
  });

  it("keeps archived members out of the current directory but discoverable with identical fields", async () => {
    const current = await listMembers(plain, { view: "current" });
    const all = await listMembers(plain, { view: "all" });
    expect(current.rows.map((row) => row.displayName)).not.toContain("Former president");
    expect(all.rows.map((row) => row.displayName)).toContain("Former president");
    const keys = new Set(
      [...current.rows, ...all.rows].map((row) => Object.keys(row).sort().join(",")),
    );
    expect([...keys]).toEqual(["appointments,displayName,id,verticals"]);
    expect(JSON.stringify(all)).not.toMatch(/archived|inactive|alumni/i);
    const formerProfile = await getMemberProfile(plain, former);
    expect(formerProfile.appointments.map((a) => [a.title, a.display])).toEqual([
      ["President", "Fall 2023 – Fall 2024"],
    ]);
    const history = await getPositionHistory(plain, positionId);
    expect(history.appointments.map((a) => a.displayName)).toEqual(["Former president"]);
    expect((await listPositions(plain)).positions.map((p) => p.title)).toEqual(["President"]);
  });

  it("rejects lifecycle filters from members and applies them for leadership", async () => {
    await expect(listMembers(plain, { lifecycle: "inactive" })).rejects.toBeInstanceOf(
      ProgressionFilterError,
    );
    await expect(listMembers(opsLead, { lifecycle: "alumni" })).rejects.toBeInstanceOf(
      ProgressionFilterError,
    );
    expect((await listMembers(plain)).canFilterLifecycle).toBe(false);
    const filtered = await listMembers(leader, { lifecycle: "inactive" });
    expect(filtered.rows.map((row) => row.displayName)).toEqual(["Target"]);
    await expect(listMembers(plain, { team: randomUUID() })).rejects.toBeInstanceOf(
      ProgressionFilterError,
    );
    await expect(listMembers(plain, { view: "secret" })).rejects.toBeInstanceOf(
      ProgressionFilterError,
    );
  });

  it("resolves authorization in the same snapshot as the returned rows", async () => {
    const pool = new Pool({
      connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
    });
    const original = policy.resolvePrincipal;
    vi.spyOn(policy, "resolvePrincipal").mockImplementation(async (...args) => {
      const principal = await original(...args);
      // Revoked and committed elsewhere AFTER this snapshot began.
      await pool.query("delete from project_membership where member_id = $1 and project_id = $2", [
        viewer,
        sharedProject,
      ]);
      return principal;
    });
    try {
      const during = await getMemberProfile(viewer, target);
      expect(during.projectHistory.map((entry) => entry.projectName)).toEqual(["Shared project"]);
    } finally {
      vi.restoreAllMocks();
      await pool.end();
    }
    expect(
      await db
        .select()
        .from(projectMembership)
        .where(
          and(
            eq(projectMembership.memberId, viewer),
            eq(projectMembership.projectId, sharedProject),
          ),
        ),
    ).toEqual([]);
    const after = await getMemberProfile(viewer, target);
    expect(after.projectHistory).toEqual([]);
  });
});
