import { db } from "@/db/client";
import {
  activity,
  member,
  person,
  project,
  projectMembership,
  projectTask,
  projectTeam,
  teamMembership,
} from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { getTask, getTeamBoard, listAssignedTasks } from "@/lib/tasks/service";
import { getTeamWorkspace } from "@/lib/teams/service";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import * as audit from "@/lib/workspace/audit";
import {
  getProject,
  listProjects,
  listTasks,
  saveProject,
  saveTask,
  saveTeam,
  setProjectMember,
  setProjectTeam,
  setTaskStatus,
} from "@/lib/workspace/service";
import { and, eq } from "drizzle-orm";
import { Pool } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
async function addPerson(
  name: string,
  permission: "administrator" | "leadership" | "member" = "member",
) {
  const [p] = await db.insert(person).values({ kind: "member" }).returning();
  if (!p) throw Error("fixture");
  await db.insert(member).values({ personId: p.id, displayName: name, orgPermission: permission });
  return p.id;
}
describe("Slice 01 cross-vertical projects", () => {
  let admin: string;
  let lead: string;
  let contributor: string;
  let viewer: string;
  let outsider: string;
  let verticalA: string;
  let verticalB: string;
  let projectId: string;
  const projectInput = (teamId: string) => ({
    name: "Cross-vertical initiative",
    description: "Private project",
    teamId,
    type: "development",
    status: "active",
    dueDate: "",
  });
  const taskInput = (teamId: string, projectId: string, assigneeId = "") => ({
    teamId,
    projectId,
    assigneeId,
    meetingId: "",
    title: "Cross-vertical task",
    description: "Private description",
    status: "todo",
    priority: "high",
    dueDate: "2026-12-01",
  });
  beforeEach(async () => {
    await resetDb();
    admin = await addPerson("Admin", "administrator");
    lead = await addPerson("Lead");
    contributor = await addPerson("Research contributor");
    viewer = await addPerson("Viewer");
    outsider = await addPerson("Vertical-only member");
    verticalA = await saveTeam(admin, {
      name: "Development",
      slug: "development",
      description: "",
    });
    verticalB = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    await setTeamAccess(admin, lead, verticalA, "lead");
    await setTeamAccess(admin, contributor, verticalB, "member");
    await setTeamAccess(admin, outsider, verticalB, "member");
    projectId = await saveProject(lead, projectInput(verticalA));
  });
  it("adds participation with attribution and no implicit access, names or counts", async () => {
    await setProjectTeam(lead, projectId, verticalB, true);
    await setProjectTeam(lead, projectId, verticalB, true);
    expect(
      await db.select().from(projectTeam).where(eq(projectTeam.projectId, projectId)),
    ).toHaveLength(2);
    expect((await getProject(lead, projectId)).verticals.map((v) => v.id)).toContain(verticalB);
    expect((await getProject(lead, projectId)).candidates.map((p) => p.id)).toContain(contributor);
    expect(await listProjects(outsider)).toEqual([]);
    expect((await getTeamWorkspace(outsider, verticalB)).projects).toEqual([]);
    expect((await getTeamBoard(outsider, verticalB)).projects).toEqual([]);
    await expect(getProject(outsider, projectId)).rejects.toThrow();
    const [join] = await db
      .select()
      .from(projectTeam)
      .where(and(eq(projectTeam.projectId, projectId), eq(projectTeam.teamId, verticalB)));
    expect(join?.createdBy).toBe(lead);
    await expect(setProjectTeam(outsider, projectId, verticalB, false)).rejects.toThrow();
  });
  it("assigns any active explicit lead/contributor independently of responsible-vertical membership", async () => {
    await setProjectTeam(lead, projectId, verticalB, true);
    await setProjectMember(lead, projectId, contributor, "contributor");
    await setProjectMember(lead, projectId, viewer, "viewer");
    const id = await saveTask(lead, taskInput(verticalA, projectId, contributor));
    expect(
      await db
        .select()
        .from(teamMembership)
        .where(and(eq(teamMembership.teamId, verticalA), eq(teamMembership.memberId, contributor))),
    ).toEqual([]);
    expect((await getProject(contributor, projectId)).canEdit).toBe(false);
    expect((await getProject(contributor, projectId)).tasks[0]).toMatchObject({
      id,
      teamId: verticalA,
      assigneeId: contributor,
    });
    expect((await getTeamBoard(lead, verticalA)).projectMembers).toContainEqual(
      expect.objectContaining({
        memberId: contributor,
        name: "Research contributor",
        role: "contributor",
      }),
    );
    await setTaskStatus(contributor, id, "blocked");
    expect((await listAssignedTasks(contributor))[0]).toMatchObject({
      id,
      status: "blocked",
    });
    await expect(saveTask(lead, taskInput(verticalA, projectId, outsider))).rejects.toThrow(
      "project leads or contributors",
    );
    await expect(saveTask(lead, taskInput(verticalA, projectId, viewer))).rejects.toThrow(
      "project leads or contributors",
    );
    await expect(saveTask(lead, taskInput(verticalA, "", contributor))).rejects.toThrow(
      "current team members",
    );
  });
  it("changes one lead, retains the former lead as collaborator and safely reassigns canonical tasks", async () => {
    await setProjectTeam(lead, projectId, verticalB, true);
    const id = await saveTask(lead, taskInput(verticalA, projectId, lead));
    const original = await getTask(lead, id);
    await saveProject(lead, projectInput(verticalB), projectId);
    expect((await getProject(lead, projectId)).record.teamId).toBe(verticalB);
    await expect(setProjectTeam(lead, projectId, verticalB, false)).rejects.toThrow(
      "Could not remove this vertical",
    );
    await expect(setProjectTeam(lead, projectId, verticalA, false)).rejects.toThrow(
      "Could not remove this vertical",
    );
    await saveTask(
      lead,
      {
        ...taskInput(verticalB, projectId, lead),
        expectedUpdatedAt: original.updatedAt.toISOString(),
      },
      id,
    );
    await setProjectTeam(lead, projectId, verticalA, false);
    expect(await getTask(lead, id)).toMatchObject({
      id,
      teamId: verticalB,
      createdAt: original.createdAt,
    });
    expect((await getTeamBoard(contributor, verticalB)).tasks).toEqual([]);
    await expect(
      db
        .insert(projectTask)
        .values({ teamId: verticalA, projectId, title: "Invalid", createdBy: admin }),
    ).rejects.toThrow();
    await expect(
      db
        .delete(projectTeam)
        .where(and(eq(projectTeam.projectId, projectId), eq(projectTeam.teamId, verticalB))),
    ).rejects.toThrow();
  });
  it("clears revoked/downgraded project assignments, preserves independent project grants on vertical removal", async () => {
    await setProjectMember(lead, projectId, contributor, "contributor");
    const id = await saveTask(lead, taskInput(verticalA, projectId, contributor));
    const standalone = await saveTask(admin, taskInput(verticalB, "", contributor));
    await setTeamAccess(admin, contributor, verticalB, null);
    expect((await getTask(admin, standalone)).assigneeId).toBeNull();
    expect((await getTask(contributor, id)).assigneeId).toBe(contributor);
    await setProjectMember(lead, projectId, contributor, "viewer");
    expect((await getTask(contributor, id)).assigneeId).toBeNull();
    await expect(setTaskStatus(contributor, id, "done")).rejects.toThrow();
    await setProjectMember(lead, projectId, contributor, "none");
    await expect(getTask(contributor, id)).rejects.toThrow();
    await setProjectMember(lead, projectId, contributor, "contributor");
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, contributor));
    await expect(saveTask(lead, taskInput(verticalA, projectId, contributor))).rejects.toThrow();
    await expect(setTaskStatus(contributor, id, "done")).rejects.toThrow();
    await expect(setProjectMember(lead, projectId, contributor, "none")).resolves.toBeUndefined();
    expect(
      await db
        .select()
        .from(projectMembership)
        .where(
          and(
            eq(projectMembership.projectId, projectId),
            eq(projectMembership.memberId, contributor),
          ),
        ),
    ).toEqual([]);
  });
  it("records identifier-only changes in the same transaction and rolls back if auditing fails", async () => {
    await setProjectTeam(lead, projectId, verticalB, true);
    const id = await saveTask(lead, taskInput(verticalA, projectId, lead));
    await saveTask(lead, taskInput(verticalB, projectId, lead), id);
    await saveProject(lead, projectInput(verticalB), projectId);
    const events = await db.select().from(activity);
    expect(events).toContainEqual(
      expect.objectContaining({
        actorId: lead,
        subjectType: "task",
        subjectId: id,
        verb: "ownership_changed",
        payload: expect.objectContaining({
          changes: expect.objectContaining({ teamId: { previous: verticalA, next: verticalB } }),
        }),
      }),
    );
    expect(JSON.stringify(events)).not.toContain("Private description");
    const before = events.length;
    const fail = vi
      .spyOn(audit, "recordWorkspaceActivity")
      .mockRejectedValueOnce(new Error("Audit unavailable"));
    try {
      await expect(setProjectTeam(lead, projectId, verticalA, false)).rejects.toThrow(
        "Audit unavailable",
      );
    } finally {
      fail.mockRestore();
    }
    expect(
      await db
        .select()
        .from(projectTeam)
        .where(and(eq(projectTeam.projectId, projectId), eq(projectTeam.teamId, verticalA))),
    ).toHaveLength(1);
    expect(await db.select().from(activity)).toHaveLength(before);
  });
  it("rejects stale property edits after persisted status changes", async () => {
    const id = await saveTask(lead, taskInput(verticalA, projectId, lead));
    const before = await getTask(lead, id);
    await setTaskStatus(lead, id, "in_progress");
    expect((await getTask(lead, id)).updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );
    await expect(
      saveTask(
        lead,
        {
          ...taskInput(verticalA, projectId, lead),
          expectedUpdatedAt: before.updatedAt.toISOString(),
        },
        id,
      ),
    ).rejects.toThrow("Task changed");
    expect((await getTask(lead, id)).status).toBe("in_progress");
  });
  it.each(["actor", "assignee"] as const)(
    "denies queued task writes after concurrent %s revocation",
    async (mode) => {
      await setProjectMember(lead, projectId, contributor, "contributor");
      const pool = new Pool({
        connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
      });
      const blocker = await pool.connect();
      const pending: Promise<unknown>[] = [];
      try {
        await blocker.query("BEGIN");
        await blocker.query("select id from project where id=$1 for update", [projectId]);
        const waitForBlocked = async (n: number) => {
          for (let attempt = 0; attempt < 100; attempt++) {
            const result = await pool.query(
              "select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%project%'",
            );
            if ((result.rows[0]?.n ?? 0) >= n) return;
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          throw Error("Expected queued project locks");
        };
        const revoke = setProjectMember(lead, projectId, contributor, "none");
        pending.push(revoke);
        await waitForBlocked(1);
        const write = saveTask(
          mode === "actor" ? contributor : lead,
          taskInput(verticalA, projectId, mode === "assignee" ? contributor : ""),
        );
        const result = write.then(
          () => "unexpected write",
          () => "denied",
        );
        pending.push(result);
        await waitForBlocked(2);
        await blocker.query("COMMIT");
        await revoke;
        expect(await result).toBe("denied");
        expect(await db.select().from(projectTask)).toEqual([]);
      } finally {
        await blocker.query("ROLLBACK");
        await Promise.allSettled(pending);
        blocker.release();
        await pool.end();
      }
    },
    10000,
  );
});
