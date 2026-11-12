import { db } from "@/db/client";
import { member, person, projectTask, team, teamMembership } from "@/db/schema";
import { listTeamAccess, setTeamAccess } from "@/lib/authz/team-admin";
import { getTask, getTeamBoard } from "@/lib/tasks/service";
import { getTeamWorkspace, listTeamDirectory } from "@/lib/teams/service";
import {
  archiveTask,
  listTasks,
  saveProject,
  saveTask,
  saveTeam,
  setProjectMember,
  setTaskStatus,
} from "@/lib/workspace/service";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

async function personFor(
  name: string,
  orgPermission: "administrator" | "leadership" | "member" = "member",
) {
  const [created] = await db.insert(person).values({ kind: "member" }).returning();
  if (!created) throw new Error("Missing fixture");
  await db.insert(member).values({ personId: created.id, displayName: name, orgPermission });
  return created.id;
}
describe("Teams workspace and canonical tasks", () => {
  let admin: string;
  let board: string;
  let lead: string;
  let ordinary: string;
  let outsider: string;
  let teamId: string;
  let otherTeam: string;
  beforeEach(async () => {
    await resetDb();
    admin = await personFor("Admin", "administrator");
    board = await personFor("Board", "leadership");
    lead = await personFor("Lead");
    ordinary = await personFor("Member");
    outsider = await personFor("Outsider");
    teamId = await saveTeam(admin, {
      name: "Education",
      slug: "education",
      description: "Internal instructors and TAs",
    });
    otherTeam = await saveTeam(admin, {
      name: "Research",
      slug: "research",
      description: "Protocol research",
    });
    await setTeamAccess(admin, lead, teamId, "lead");
    await setTeamAccess(admin, ordinary, teamId, "member");
  });
  const input = (teamId: string, assigneeId = "") => ({
    teamId,
    projectId: "",
    meetingId: "",
    title: "Prepare workshop",
    description: "Persisted task notes",
    status: "todo",
    priority: "high",
    dueDate: "2026-11-20",
    assigneeId,
  });
  it("creates teams, returns scoped SQL counts/leads, and exposes new teams to Administration", async () => {
    expect(
      (await listTeamDirectory(ordinary)).map((row) => [
        row.id,
        row.memberCount,
        row.leads,
        row.mine,
      ]),
    ).toEqual([[teamId, 2, "Lead", true]]);
    expect(await listTeamDirectory(outsider)).toEqual([]);
    expect(await listTeamDirectory(board)).toHaveLength(2);
    expect((await listTeamAccess(admin)).teams.some((row) => row.id === otherTeam)).toBe(true);
    const before = (await getTeamWorkspace(lead, teamId)).record;
    await saveTeam(
      admin,
      { name: "Education", slug: "education", description: "Updated focus" },
      teamId,
    );
    const after = (await getTeamWorkspace(ordinary, teamId)).record;
    expect(after.description).toBe("Updated focus");
    expect(after.updatedAt.getTime()).toBeGreaterThanOrEqual(before.updatedAt.getTime());
    await expect(saveTeam(board, { name: "No", slug: "no", description: "" })).rejects.toThrow();
    await expect(getTeamWorkspace(outsider, teamId)).rejects.toThrow();
    await expect(
      saveTeam(admin, { name: "Education", slug: "duplicate", description: "" }),
    ).rejects.toThrow();
  });
  it("uses one membership association for multiple teams and roster management", async () => {
    await setTeamAccess(admin, ordinary, otherTeam, "lead");
    expect(await listTeamDirectory(ordinary)).toHaveLength(2);
    expect((await getTeamWorkspace(ordinary, otherTeam)).people).toMatchObject([
      { id: ordinary, role: "lead" },
    ]);
    await expect(setTeamAccess(lead, ordinary, teamId, "lead")).rejects.toThrow();
    await setTeamAccess(admin, ordinary, teamId, "lead");
    expect(
      (await getTeamWorkspace(admin, teamId)).people.find((row) => row.id === ordinary)?.role,
    ).toBe("lead");
    await setTeamAccess(admin, ordinary, otherTeam, null);
    expect(
      await db
        .select()
        .from(teamMembership)
        .where(and(eq(teamMembership.memberId, ordinary), eq(teamMembership.teamId, teamId))),
    ).toHaveLength(1);
  });
  it("persists team-only tasks, edits properties, changes all board states and keeps stable identity", async () => {
    const id = await saveTask(lead, input(teamId, ordinary));
    expect(await getTask(ordinary, id)).toMatchObject({
      id,
      teamId,
      projectId: null,
      assigneeId: ordinary,
      description: "Persisted task notes",
      canEdit: false,
    });
    await saveTask(
      lead,
      { ...input(teamId, ordinary), title: "Revised title", priority: "low" },
      id,
    );
    for (const status of ["in_progress", "blocked", "done", "todo"]) {
      await setTaskStatus(lead, id, status);
      expect((await getTeamBoard(ordinary, teamId)).tasks[0]).toMatchObject({
        id,
        status,
        title: "Revised title",
        priority: "low",
      });
    }
    const persisted = await db.select().from(projectTask).where(eq(projectTask.id, id));
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.createdAt).toBeInstanceOf(Date);
    expect(persisted[0]?.updatedAt).toBeInstanceOf(Date);
    await archiveTask(lead, id);
    expect((await getTeamBoard(lead, teamId)).tasks).toEqual([]);
  });
  it("checks live team-only write authority, candidates, archived identities and immutable owning scopes", async () => {
    const id = await saveTask(lead, input(teamId));
    for (const actor of [ordinary, outsider, board]) {
      await expect(saveTask(actor, input(teamId))).rejects.toThrow();
      await expect(setTaskStatus(actor, id, "done")).rejects.toThrow();
    }
    await expect(getTask(outsider, id)).rejects.toThrow();
    await expect(saveTask(admin, input(otherTeam), id)).rejects.toThrow();
    await expect(saveTask(lead, input(teamId, outsider))).rejects.toThrow("current team members");
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, ordinary));
    await expect(saveTask(lead, input(teamId, ordinary))).rejects.toThrow();
    expect((await getTeamWorkspace(admin, teamId)).people).toHaveLength(1);
    await setTeamAccess(admin, lead, teamId, null);
    await expect(setTaskStatus(lead, id, "done")).rejects.toThrow();
    await expect(getTask(lead, id)).rejects.toThrow();
  });
  it("preserves private project boundaries and returns the same task through project and board reads", async () => {
    const projectId = await saveProject(lead, {
      name: "Private project",
      description: "",
      teamId,
      type: "education",
      status: "active",
      dueDate: "",
    });
    const id = await saveTask(lead, { ...input(teamId, lead), projectId });
    expect((await getTeamBoard(ordinary, teamId)).tasks).toEqual([]);
    await expect(getTask(ordinary, id)).rejects.toThrow();
    await expect(setTaskStatus(ordinary, id, "done")).rejects.toThrow();
    await setProjectMember(lead, projectId, ordinary, "contributor");
    await setTaskStatus(ordinary, id, "blocked");
    expect((await listTasks(ordinary, { projectId }))[0]).toMatchObject({ id, status: "blocked" });
    expect((await getTeamBoard(ordinary, teamId)).tasks[0]).toMatchObject({
      id,
      status: "blocked",
      canEdit: true,
    });
    const unrelated = await saveProject(admin, {
      name: "Different team",
      description: "",
      teamId: otherTeam,
      type: "research",
      status: "active",
      dueDate: "",
    });
    await expect(saveTask(admin, { ...input(teamId), projectId: unrelated })).rejects.toThrow();
    await expect(
      db
        .insert(projectTask)
        .values({ teamId, projectId: unrelated, title: "Mismatch", createdBy: admin }),
    ).rejects.toThrow();
    await expect(saveTask(lead, { ...input(teamId), projectId }, id)).resolves.toBe(id);
  });
  it("changes a task’s optional project association only with authority in both old and new scopes", async () => {
    const projectId = await saveProject(admin, {
      name: "Association target",
      description: "",
      teamId,
      type: "education",
      status: "active",
      dueDate: "",
    });
    const id = await saveTask(lead, input(teamId));
    await expect(saveTask(lead, { ...input(teamId), projectId }, id)).rejects.toThrow();
    await saveTask(admin, { ...input(teamId), projectId }, id);
    expect((await getTask(admin, id)).projectId).toBe(projectId);
    await expect(saveTask(lead, input(teamId), id)).rejects.toThrow();
    await saveTask(admin, input(teamId), id);
    expect((await getTask(ordinary, id)).projectId).toBeNull();
    expect(await db.select().from(projectTask).where(eq(projectTask.id, id))).toHaveLength(1);
  });
  it("rejects invalid dates/statuses and conflicting drag updates without overwriting newer state", async () => {
    const id = await saveTask(lead, input(teamId));
    await setTaskStatus(lead, id, "blocked", "todo");
    await expect(setTaskStatus(lead, id, "done", "todo")).rejects.toThrow("Task changed");
    expect((await getTask(lead, id)).status).toBe("blocked");
    await expect(saveTask(lead, { ...input(teamId), dueDate: "2026-02-31" })).rejects.toThrow();
    await expect(saveTask(lead, { ...input(teamId), title: " " })).rejects.toThrow();
    await expect(setTaskStatus(lead, id, "invalid")).rejects.toThrow();
    await expect(
      db.insert(projectTask).values({ teamId, title: " ", createdBy: admin }),
    ).rejects.toThrow();
  });
});
