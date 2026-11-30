import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import {
  activity,
  meetingTaskReview,
  member,
  person,
  projectMilestoneTask,
  projectTask,
  teamMembership,
  workspaceDecision,
  workspaceMeetingAttendee,
} from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  archiveDecision,
  getMeetingWorkspace,
  listDecisions,
  publishBoardTask,
  saveBoardMeeting,
  saveDecision,
  setMeetingAttendance,
  setMeetingContext,
  setTaskReview,
} from "@/lib/meetings/service";
import { getTask, getTeamBoard, listAssignedTasks } from "@/lib/tasks/service";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import * as audit from "@/lib/workspace/audit";
import { executeProjectCommand, getProjectExecution } from "@/lib/workspace/project-execution";
import {
  approveTask,
  archiveProject,
  archiveTask,
  getProject,
  saveMeeting,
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

async function identity(
  displayName: string,
  orgPermission: "administrator" | "leadership" | "member" = "member",
) {
  const id = randomUUID();
  await db.insert(person).values({ id, kind: "member" });
  await db.insert(member).values({ personId: id, displayName, orgPermission });
  return id;
}

async function rowFor(id: string) {
  const [task] = await db.select().from(projectTask).where(eq(projectTask.id, id));
  if (!task) throw new Error("Missing test task.");
  return task;
}

async function preview(taskId: string) {
  const row = await rowFor(taskId);
  return {
    taskId,
    teamId: row.teamId,
    projectId: row.projectId ?? "",
    assigneeId: row.assigneeId ?? "",
    expectedUpdatedAt: row.updatedAt.toISOString(),
    title: "Share the demonstration",
    description: "",
    confirm: "on",
  };
}

async function errorMessage(command: Promise<unknown>) {
  try {
    await command;
  } catch (error) {
    if (error instanceof Error) return error.message;
    throw error;
  }
  throw new Error("Expected failure");
}

const dates = {
  origin: "2026-01-05T17:00:00Z",
  later: "2026-02-05T17:00:00Z",
  future: "2026-03-05T17:00:00Z",
};

describe("Cycle 01 shared task and meeting boundaries", () => {
  let admin: string;
  let chair: string;
  let opsLead: string;
  let opsMember: string;
  let lead: string;
  let contributor: string;
  let outsider: string;
  let ops: string;
  let dev: string;
  let research: string;
  let projectId: string;
  let second: string;
  let origin: string;
  const meeting = (title: string, heldAt = dates.origin) => ({
    title,
    heldAt,
    agenda: "",
    notes: "private board narrative",
    status: "held",
  });
  const action = (overrides: Record<string, string> = {}) => ({
    teamId: dev,
    meetingId: origin,
    projectId,
    assigneeId: "",
    title: "private board task",
    description: "private text",
    dueDate: "",
    priority: "medium",
    status: "todo",
    ...overrides,
  });
  const milestone = () =>
    executeProjectCommand(lead, { operation: "create_milestone", projectId, title: "Launch" });

  beforeEach(async () => {
    await resetDb();
    admin = await identity("Admin", "administrator");
    chair = await identity("Chair", "leadership");
    opsLead = await identity("Operations lead");
    opsMember = await identity("Operations member");
    lead = await identity("Project lead");
    contributor = await identity("Contributor");
    outsider = await identity("Outsider");
    const vertical = (name: string, slug: string) =>
      saveTeam(admin, { name, slug, description: "" });
    ops = await vertical("Operations", "operations-partnerships");
    dev = await vertical("Development", "development");
    research = await vertical("Research", "research");
    await setTeamAccess(admin, opsLead, ops, "lead");
    await setTeamAccess(admin, opsMember, ops, "member");
    await setTeamAccess(admin, lead, dev, "lead");
    await setTeamAccess(admin, contributor, dev, "member");
    const p = { teamId: dev, name: "Pilot", type: "development", status: "active", dueDate: "" };
    projectId = await saveProject(admin, p);
    second = await saveProject(admin, { ...p, name: "Second pilot" });
    await setProjectTeam(admin, projectId, research, true);
    await setProjectMember(admin, projectId, lead, "lead");
    await setProjectMember(admin, projectId, contributor, "contributor");
    origin = await saveBoardMeeting(chair, meeting("Origin"));
  });

  it("denies restricted milestone links for every role, then associates the published canonical UUID", async () => {
    const id = await milestone();
    const taskId = await saveTask(chair, action());
    const link = { operation: "link_task", projectId, id, taskId };
    for (const actor of [admin, chair, opsLead, opsMember, lead, contributor, outsider]) {
      const unknown = await errorMessage(
        executeProjectCommand(actor, { ...link, taskId: randomUUID() }),
      );
      expect(await errorMessage(executeProjectCommand(actor, link))).toBe(unknown);
      expect(
        await errorMessage(executeProjectCommand(actor, { ...link, operation: "unlink_task" })),
      ).toBe(unknown);
    }
    await expect(
      db
        .insert(projectMilestoneTask)
        .values({ projectId, milestoneId: id, taskId, createdBy: admin }),
    ).rejects.toThrow("unavailable for milestone");
    const hidden = await getProjectExecution(lead, projectId);
    expect(hidden.taskChoices).toEqual([]);
    expect(hidden.milestones[0]?.tasks).toEqual([]);
    expect((await getProject(lead, projectId)).tasks).toEqual([]);
    expect((await getTeamBoard(lead, dev)).tasks).toEqual([]);
    expect(await listAssignedTasks(contributor)).toEqual([]);
    expect((await getProject(admin, projectId)).tasks.map((t) => t.id)).toEqual([taskId]);
    await publishBoardTask(chair, await preview(taskId));
    await executeProjectCommand(lead, link);
    const execution = await getProjectExecution(contributor, projectId);
    expect(execution.milestones[0]?.tasks).toEqual([
      { id: taskId, title: "Share the demonstration", status: "todo" },
    ]);
    expect(await getTask(contributor, taskId)).toMatchObject({
      id: taskId,
      meetingId: null,
      boardVisibility: null,
      publishedAt: null,
      publishedBy: null,
    });
    const projectAudit = (await db.select().from(activity)).filter(
      (row) => row.subjectType === "project",
    );
    expect(
      projectAudit
        .filter((row) => JSON.stringify(row.payload).includes(taskId))
        .map((row) => row.verb),
    ).toEqual(["milestone_task_linked"]);
    expect(JSON.stringify(projectAudit)).not.toContain(origin);
  });

  it("returns equivalent errors for unknown and hidden IDs before stale or scope validation", async () => {
    const taskId = await saveTask(chair, action({ teamId: research }));
    const stale = action({
      meetingId: "",
      expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
      teamId: randomUUID(),
    });
    expect(await errorMessage(saveTask(lead, stale, taskId))).toBe(
      await errorMessage(saveTask(lead, stale, randomUUID())),
    );
    const active = await errorMessage(setProjectTeam(lead, projectId, research, false));
    await archiveTask(admin, taskId);
    expect(await errorMessage(setProjectTeam(lead, projectId, research, false))).toBe(active);
    expect(active).toBe("Could not remove this vertical from the project.");
  });

  it("preserves a redacted vertical origin and invisible decision context on ordinary edits", async () => {
    const devMeeting = await saveMeeting(admin, {
      teamId: research,
      title: "Research sync",
      heldAt: dates.origin,
      notes: "",
    });
    const taskId = await saveTask(admin, action({ meetingId: devMeeting, teamId: research }));
    expect((await getTask(lead, taskId)).meetingId).toBeNull();
    await saveTask(
      lead,
      action({ meetingId: "", teamId: research, title: "Wording correction" }),
      taskId,
    );
    expect((await rowFor(taskId)).meetingId).toBe(devMeeting);
    const decisionId = await saveDecision(admin, {
      meetingId: origin,
      title: "Plan",
      rationale: "Agreed at the meeting",
      projectId: second,
      teamId: research,
    });
    const seen = (await listDecisions(opsLead, origin))[0];
    expect(seen?.record).toMatchObject({ projectId: null, teamId: null });
    await saveDecision(
      opsLead,
      {
        meetingId: origin,
        title: "Corrected",
        rationale: "Agreed at the meeting",
        projectId: "",
        teamId: "",
      },
      decisionId,
    );
    const [stored] = await db
      .select()
      .from(workspaceDecision)
      .where(eq(workspaceDecision.id, decisionId));
    expect(stored).toMatchObject({ title: "Corrected", projectId: second, teamId: research });
    await expect(
      saveDecision(
        opsLead,
        { meetingId: origin, title: "Clear", projectChange: "clear" },
        decisionId,
      ),
    ).rejects.toThrow();
    const events = await db
      .select()
      .from(activity)
      .where(and(eq(activity.subjectId, decisionId), eq(activity.verb, "updated")));
    expect(events[0]?.payload.fields).toEqual(["title"]);
  });

  it("enforces reviewed publication and an independent confirmation for later audience changes", async () => {
    const taskId = await saveTask(chair, action());
    const stale = await preview(taskId);
    await setTaskStatus(chair, taskId, "blocked");
    await expect(publishBoardTask(chair, stale)).rejects.toThrow("new publication preview");
    const fresh = await preview(taskId);
    await expect(publishBoardTask(chair, { ...fresh, projectId: second })).rejects.toThrow(
      "new publication preview",
    );
    await expect(
      db.insert(projectTask).values({
        title: "invalid",
        teamId: dev,
        projectId,
        meetingId: origin,
        createdBy: admin,
        boardVisibility: "published",
        publishedAt: new Date(),
        publishedBy: admin,
      }),
    ).rejects.toThrow("must start restricted");
    await expect(
      db.insert(projectTask).values({
        title: "ordinary with publication metadata",
        teamId: dev,
        projectId,
        createdBy: admin,
        publishedAt: new Date(),
        publishedBy: admin,
      }),
    ).rejects.toThrow("task_board_publication_consistent");
    await publishBoardTask(chair, fresh);
    await expect(
      db.update(projectTask).set({ publishedBy: admin }).where(eq(projectTask.id, taskId)),
    ).rejects.toThrow("metadata is immutable");
    await expect(
      db
        .update(projectTask)
        .set({ publishedAt: new Date("2025-01-01") })
        .where(eq(projectTask.id, taskId)),
    ).rejects.toThrow("metadata is immutable");
    const current = await rowFor(taskId);
    const move = action({
      meetingId: "",
      projectId: second,
      expectedUpdatedAt: current.updatedAt.toISOString(),
    });
    await expect(saveTask(chair, move, taskId)).rejects.toThrow("Confirm the new task audience");
    await saveTask(chair, { ...move, confirmAudience: "on" }, taskId);
    expect(await rowFor(taskId)).toMatchObject({
      id: taskId,
      projectId: second,
      meetingId: origin,
      publishedAt: current.publishedAt,
    });
    const events = await db
      .select()
      .from(activity)
      .where(eq(activity.verb, "task_audience_changed"));
    expect(events).toMatchObject([
      {
        subjectId: origin,
        subjectType: "meeting",
        payload: { changes: { projectId: { previous: projectId, next: second } } },
      },
    ]);
  });

  it("separates Operations management from task creation and publication and scopes both ends", async () => {
    expect((await getMeetingWorkspace(opsLead, origin)).canManage).toBe(true);
    expect((await getMeetingWorkspace(opsMember, origin)).canManage).toBe(false);
    expect(await getMeetingWorkspace(opsLead, origin)).toMatchObject({
      canCreateTasks: false,
      canPublishTasks: false,
    });
    await saveBoardMeeting(opsLead, meeting("Operations agenda"), origin);
    await expect(saveBoardMeeting(opsMember, meeting("Denied"), origin)).rejects.toThrow();
    await expect(saveTask(opsLead, action({ teamId: ops, projectId: "" }))).rejects.toThrow();
    const taskId = await saveTask(
      admin,
      action({ teamId: ops, projectId: "", assigneeId: opsMember }),
    );
    await expect(publishBoardTask(opsLead, await preview(taskId))).rejects.toThrow();
    const link = { meetingId: origin, kind: "team", targetId: research, operation: "add" };
    await expect(setMeetingContext(opsLead, link)).rejects.toThrow();
    await setMeetingContext(chair, link);
    await expect(setMeetingContext(opsLead, { ...link, operation: "remove" })).rejects.toThrow();
    expect((await getMeetingWorkspace(opsLead, origin)).contextTeams).toEqual([]);
    await expect(
      setMeetingContext(opsLead, { ...link, kind: "project", targetId: projectId }),
    ).rejects.toThrow();
    await setProjectMember(admin, projectId, opsLead, "viewer");
    await setMeetingContext(opsLead, { ...link, kind: "project", targetId: projectId });
    const attendance = { meetingId: origin, memberId: outsider, status: "present" };
    await setMeetingAttendance(opsLead, attendance);
    const attendees = await db.select().from(workspaceMeetingAttendee);
    await expect(getMeetingWorkspace(outsider, origin)).rejects.toThrow();
    await setMeetingAttendance(chair, attendance);
    expect(await db.select().from(workspaceMeetingAttendee)).toEqual(attendees);
    await setTeamAccess(admin, opsMember, ops, null);
    expect((await rowFor(taskId)).assigneeId).toBe(opsMember);
    await expect(getMeetingWorkspace(opsMember, origin)).rejects.toThrow();
    expect((await getMeetingWorkspace(opsLead, origin)).actionItems[0]?.assignmentNeedsReview).toBe(
      true,
    );
  });

  it("keeps archived decision lineage and rejects missing new rationale", async () => {
    const later = await saveBoardMeeting(chair, meeting("Later", dates.later));
    await expect(
      saveDecision(chair, { meetingId: origin, title: "No rationale", rationale: "..." }),
    ).rejects.toThrow("rationale");
    const first = await saveDecision(chair, {
      meetingId: origin,
      title: "Original",
      rationale: "Initial scope.",
    });
    const successor = await saveDecision(chair, {
      meetingId: later,
      title: "Revised",
      rationale: "Scope expanded.",
      supersedesDecisionId: first,
    });
    await archiveDecision(chair, successor);
    expect((await listDecisions(chair, origin))[0]).toMatchObject({
      superseded: true,
      supersedingMeetingId: later,
      supersededById: successor,
    });
    expect((await listDecisions(chair, later))[0]).toMatchObject({
      previousMeetingId: origin,
      record: { archivedAt: expect.any(Date) },
    });
    await expect(
      saveDecision(chair, {
        meetingId: later,
        title: "Again",
        rationale: "Another change.",
        supersedesDecisionId: first,
      }),
    ).rejects.toThrow("already been superseded");
  });

  it("uses the same carryover rule for choices and writes and retains archived review history", async () => {
    const later = await saveBoardMeeting(chair, meeting("Later", dates.later));
    const future = await saveBoardMeeting(chair, meeting("Future", dates.future));
    const taskId = await saveTask(chair, action({ status: "blocked" }));
    await publishBoardTask(chair, await preview(taskId));
    const id = await milestone();
    await executeProjectCommand(lead, { operation: "link_task", projectId, id, taskId });
    const futureId = await saveTask(chair, action({ meetingId: future }));
    const unrelated = await saveTask(chair, action({ meetingId: "" }));
    expect((await getMeetingWorkspace(chair, later)).candidates.map((t) => t.id)).toEqual([taskId]);
    for (const invalid of [futureId, unrelated])
      await expect(
        setTaskReview(chair, { meetingId: later, taskId: invalid, operation: "add" }),
      ).rejects.toThrow("unavailable");
    await setTaskReview(chair, { meetingId: later, taskId, operation: "add" });
    await expect(saveBoardMeeting(chair, meeting("Moved", dates.future), origin)).rejects.toThrow(
      "review history",
    );
    await expect(saveBoardMeeting(chair, meeting("Moved", dates.origin), later)).rejects.toThrow(
      "review history",
    );
    await setTaskStatus(chair, taskId, "done");
    await archiveTask(chair, taskId);
    await archiveProject(admin, projectId);
    expect((await getMeetingWorkspace(chair, later)).reviewed[0]).toMatchObject({
      id: taskId,
      statusAtReview: "blocked",
      status: "done",
      archivedAt: expect.any(Date),
      projectArchivedAt: expect.any(Date),
    });
    expect((await getProjectExecution(admin, projectId)).milestones[0]?.tasks).toEqual([]);
    await expect(getTask(admin, taskId)).rejects.toThrow();
    await setTaskReview(chair, { meetingId: later, taskId, operation: "remove" });
    expect(await db.select().from(meetingTaskReview)).toEqual([]);
    expect((await rowFor(taskId)).id).toBe(taskId);
  });

  it("rolls board approval and archive back when transactional auditing fails", async () => {
    const taskId = await saveTask(admin, action({ status: "in_review" }));
    try {
      vi.spyOn(audit, "recordWorkspaceActivity").mockRejectedValueOnce(
        new Error("Audit unavailable"),
      );
      await expect(approveTask(admin, taskId)).rejects.toThrow("Audit unavailable");
      expect((await rowFor(taskId)).status).toBe("in_review");
      await approveTask(admin, taskId);
      vi.spyOn(audit, "recordWorkspaceActivity").mockRejectedValueOnce(
        new Error("Audit unavailable"),
      );
      await expect(archiveTask(admin, taskId)).rejects.toThrow("Audit unavailable");
      expect((await rowFor(taskId)).archivedAt).toBeNull();
    } finally {
      vi.restoreAllMocks();
    }
  });

  async function waitForWaiters(pool: Pool, count: number) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const { rows } = await pool.query(
        "select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'",
      );
      if ((rows[0]?.n ?? 0) >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("Expected queued database locks.");
  }

  it("queues context and task creation on project-first locks without inversion", async () => {
    const pool = new Pool({
      connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
    });
    const blocker = await pool.connect();
    const pending: Promise<unknown>[] = [];
    try {
      await blocker.query("begin");
      await blocker.query("select id from workspace_meeting where id=$1 for update", [origin]);
      pending.push(
        setMeetingContext(chair, {
          meetingId: origin,
          kind: "project",
          targetId: projectId,
          operation: "add",
        }),
      );
      await waitForWaiters(pool, 1);
      pending.push(saveTask(chair, action()));
      await waitForWaiters(pool, 2);
      await blocker.query("commit");
      expect((await Promise.allSettled(pending)).map((p) => p.status)).toEqual([
        "fulfilled",
        "fulfilled",
      ]);
    } finally {
      await blocker.query("rollback");
      await Promise.allSettled(pending);
      blocker.release();
      await pool.end();
    }
  }, 10000);

  it("denies queued Operations management after role revocation while preserving read access", async () => {
    const pool = new Pool({
      connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
    });
    const blocker = await pool.connect();
    const pending: Promise<unknown>[] = [];
    try {
      await blocker.query("begin");
      await blocker.query("select person_id from member where person_id=$1 for update", [opsLead]);
      const result = errorMessage(saveBoardMeeting(opsLead, meeting("Denied change"), origin));
      pending.push(result);
      await waitForWaiters(pool, 1);
      await blocker.query(
        "update team_membership set role='member' where member_id=$1 and team_id=$2",
        [opsLead, ops],
      );
      await blocker.query("commit");
      expect(await result).toContain("unavailable");
      expect(await getMeetingWorkspace(opsLead, origin)).toMatchObject({
        canManage: false,
        record: { title: "Origin" },
      });
      expect(
        await db.select().from(teamMembership).where(eq(teamMembership.memberId, opsLead)),
      ).toMatchObject([{ role: "member" }]);
    } finally {
      await blocker.query("rollback");
      await Promise.allSettled(pending);
      blocker.release();
      await pool.end();
    }
  }, 10000);
});
