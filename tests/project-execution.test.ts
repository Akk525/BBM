import { projectExecutionAction } from "@/app/project-execution-actions";
import ProjectPage from "@/app/projects/[projectId]/page";
import { db } from "@/db/client";
import {
  activity,
  member,
  person,
  projectMilestone,
  projectMilestoneTask,
  projectOutcome,
  projectTask,
  projectUpdate,
  workspaceMeeting,
} from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { getTask, getTeamBoard } from "@/lib/tasks/service";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import * as audit from "@/lib/workspace/audit";
import { executeProjectCommand, getProjectExecution } from "@/lib/workspace/project-execution";
import type { ProjectExecutionCommand } from "@/lib/workspace/project-execution-validation";
import {
  WorkspaceAccessError,
  archiveProject,
  archiveTask,
  listTasks,
  saveProject,
  saveTask,
  saveTeam,
  setProjectMember,
  setProjectTeam,
} from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const auth = vi.hoisted(() => ({ actor: "", origin: "" }));
vi.mock("@/lib/auth/session", () => ({
  getSession: async () => (auth.actor ? { memberId: auth.actor } : null),
}));
vi.mock("@/lib/authz/guards", () => ({
  requirePagePrincipal: async () => ({ memberId: auth.actor, orgPermission: "member" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "bum.example.com", origin: auth.origin }),
}));

async function identity(
  name: string,
  orgPermission: "member" | "leadership" | "administrator" = "member",
) {
  const [row] = await db.insert(person).values({ kind: "member" }).returning();
  if (!row) throw new Error("Missing member fixture.");
  await db.insert(member).values({ personId: row.id, displayName: name, orgPermission });
  return row.id;
}

function version(record: { id: string; updatedAt: Date }) {
  return { id: record.id, expectedUpdatedAt: record.updatedAt.toISOString() };
}

describe("Slice 03 project execution", () => {
  let admin: string;
  let lead: string;
  let contributor: string;
  let spectator: string;
  let outsider: string;
  let leadership: string;
  let dev: string;
  let research: string;
  let projectId: string;
  let second: string;

  const update = {
    operation: "publish_update",
    summary: "Private reported progress",
    blockers: "Private blocker",
    nextSteps: "Private next steps",
    periodStart: "2026-11-02",
    periodEnd: "2026-11-09",
  } as const;
  const outcome = {
    operation: "record_outcome",
    category: "prototype_completed",
    outcomeDate: "2026-11-05",
    description: "Private result",
    evidenceUrl: "https://example.org/prototype",
  } as const;

  async function createMilestone(title = "Private checkpoint") {
    return executeProjectCommand(lead, { operation: "create_milestone", projectId, title });
  }

  async function milestone(id: string) {
    const record = (await getProjectExecution(lead, projectId)).milestones.find(
      (row) => row.id === id,
    );
    if (!record) throw new Error("Missing milestone fixture.");
    return record;
  }

  function taskInput(target: string, overrides: Record<string, string> = {}) {
    return {
      teamId: dev,
      projectId: target,
      assigneeId: "",
      meetingId: "",
      title: "Private task",
      description: "",
      status: "todo",
      priority: "medium",
      dueDate: "",
      ...overrides,
    };
  }

  beforeEach(async () => {
    await resetDb();
    admin = await identity("Admin", "administrator");
    lead = await identity("Execution lead");
    contributor = await identity("Update author");
    spectator = await identity("Viewer");
    outsider = await identity("Vertical member");
    leadership = await identity("Leadership", "leadership");
    dev = await saveTeam(admin, { name: "Development", slug: "development", description: "" });
    research = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    await setTeamAccess(admin, outsider, dev, "member");
    const input = {
      name: "Research project",
      teamId: dev,
      description: "",
      type: "research",
      status: "active",
      dueDate: "",
    };
    projectId = await saveProject(admin, input);
    second = await saveProject(admin, { ...input, name: "Restricted other project" });
    await setProjectTeam(admin, projectId, research, true);
    await setProjectMember(admin, projectId, lead, "lead");
    await setProjectMember(admin, projectId, contributor, "contributor");
    await setProjectMember(admin, projectId, spectator, "viewer");
    auth.actor = admin;
    auth.origin = "https://bum.example.com";
  });

  it("orders milestones by stable rank, ignores archived rows when moving, and rejects stale writes", async () => {
    const first = await createMilestone("Discover");
    const middle = await createMilestone("Review");
    const last = await createMilestone("Release");
    expect(
      (await getProjectExecution(spectator, projectId)).milestones.map((row) => row.id),
    ).toEqual([first, middle, last]);
    await executeProjectCommand(lead, {
      operation: "archive_milestone",
      projectId,
      ...version(await milestone(middle)),
    });
    const previous = version(await milestone(last));
    await executeProjectCommand(lead, {
      operation: "move_milestone",
      projectId,
      ...previous,
      direction: "up",
    });
    expect(
      (await getProjectExecution(spectator, projectId)).milestones.map((row) => row.id),
    ).toEqual([last, middle, first]);
    await expect(
      executeProjectCommand(lead, {
        operation: "move_milestone",
        projectId,
        ...previous,
        direction: "down",
      }),
    ).rejects.toThrow("changed");
    await expect(
      executeProjectCommand(lead, {
        operation: "move_milestone",
        projectId,
        ...version(await milestone(last)),
        direction: "up",
      }),
    ).rejects.toThrow("already at");
  });

  it("enforces lifecycle transitions and completion/archive timestamp invariants", async () => {
    const id = await createMilestone();
    const edit = async (status: string, title = "Checkpoint") =>
      executeProjectCommand(lead, {
        operation: "edit_milestone",
        projectId,
        ...version(await milestone(id)),
        title,
        targetDate: "2026-11-25",
        status,
      });
    expect(await milestone(id)).toMatchObject({ status: "planned", completedAt: null });
    await edit("blocked");
    await edit("completed");
    const completed = await milestone(id);
    expect(completed.completedAt).toBeInstanceOf(Date);
    expect(completed.completedAt).toEqual(completed.updatedAt);
    await edit("completed", "Renamed");
    expect((await milestone(id)).completedAt).toEqual(completed.completedAt);
    await expect(edit("cancelled")).rejects.toThrow("transition");
    await edit("in_progress");
    expect(await milestone(id)).toMatchObject({ status: "in_progress", completedAt: null });
    await edit("cancelled");
    await expect(edit("completed")).rejects.toThrow("transition");
    await edit("planned");
    await expect(
      db.update(projectMilestone).set({ status: "completed" }).where(eq(projectMilestone.id, id)),
    ).rejects.toThrow("project_milestone_completion");
    await expect(
      db
        .update(projectMilestone)
        .set({ archivedAt: new Date("2000-01-01") })
        .where(eq(projectMilestone.id, id)),
    ).rejects.toThrow("project_milestone_dates");
    await executeProjectCommand(lead, {
      operation: "archive_milestone",
      projectId,
      ...version(await milestone(id)),
    });
    const archived = await milestone(id);
    expect(archived.archivedAt).toBeInstanceOf(Date);
    await expect(edit("completed")).rejects.toThrow("unavailable");
  });

  it("links one canonical task to multiple milestones while preserving the responsible vertical, assignee, provenance and Kanban state", async () => {
    const a = await createMilestone();
    const b = await createMilestone("Second milestone");
    const [meeting] = await db
      .insert(workspaceMeeting)
      .values({
        teamId: research,
        title: "Private meeting title",
        notes: "Private meeting notes",
        heldAt: new Date(),
        createdBy: admin,
      })
      .returning();
    if (!meeting) throw new Error("Missing meeting fixture.");
    const taskId = await saveTask(
      admin,
      taskInput(projectId, {
        meetingId: meeting.id,
        assigneeId: contributor,
        teamId: research,
      }),
    );
    const [before] = await db.select().from(projectTask).where(eq(projectTask.id, taskId));
    for (const id of [a, b])
      await executeProjectCommand(lead, { operation: "link_task", projectId, id, taskId });
    await expect(
      executeProjectCommand(lead, { operation: "link_task", projectId, id: a, taskId }),
    ).rejects.toThrow("already linked");
    await executeProjectCommand(lead, {
      operation: "edit_milestone",
      projectId,
      ...version(await milestone(a)),
      status: "completed",
      title: "Done checkpoint",
    });
    expect(await db.select().from(projectTask)).toEqual([before]);
    expect((await getTeamBoard(admin, research)).tasks.map((row) => row.id)).toEqual([taskId]);
    expect(await getTask(contributor, taskId)).toMatchObject({
      id: taskId,
      teamId: research,
      assigneeId: contributor,
      status: "todo",
    });
    expect((await getProjectExecution(spectator, projectId)).milestones[0]?.tasks).toEqual([
      { id: taskId, title: "Private task", status: "todo" },
    ]);
    await executeProjectCommand(lead, { operation: "unlink_task", projectId, id: b, taskId });
    await executeProjectCommand(lead, {
      operation: "archive_milestone",
      projectId,
      ...version(await milestone(a)),
    });
    expect(await db.select().from(projectTask)).toEqual([before]);
    expect(await db.select().from(projectMilestoneTask)).toMatchObject([
      { milestoneId: a, taskId },
    ]);
    expect((await milestone(a)).tasks).toHaveLength(1);
    await archiveTask(admin, taskId);
    expect((await milestone(a)).tasks).toEqual([]);
    expect((await getProjectExecution(lead, projectId)).taskChoices).toEqual([]);
    expect(await db.select().from(projectMilestoneTask)).toHaveLength(1);
  });

  it("rejects cross-project and team-only associations in the service and composite foreign keys", async () => {
    const id = await createMilestone();
    const foreignTask = await saveTask(admin, taskInput(second));
    const teamTask = await saveTask(admin, taskInput(""));
    expect((await getProjectExecution(lead, projectId)).taskChoices).toEqual([]);
    for (const taskId of [foreignTask, teamTask]) {
      await expect(
        executeProjectCommand(lead, { operation: "link_task", projectId, id, taskId }),
      ).rejects.toThrow("unavailable");
      await expect(
        db
          .insert(projectMilestoneTask)
          .values({ projectId, milestoneId: id, taskId, createdBy: admin }),
      ).rejects.toThrow("project_milestone_task_task_fk");
    }
    const ownTask = await saveTask(admin, taskInput(projectId));
    await expect(
      db
        .insert(projectMilestoneTask)
        .values({ projectId: second, milestoneId: id, taskId: foreignTask, createdBy: admin }),
    ).rejects.toThrow("project_milestone_task_milestone_fk");
    await expect(
      executeProjectCommand(admin, {
        operation: "link_task",
        projectId: second,
        id,
        taskId: ownTask,
      }),
    ).rejects.toThrow("Milestone is unavailable");
  });

  it("atomically detaches links when moving a task while allowing regular task edits", async () => {
    const id = await createMilestone();
    const taskId = await saveTask(admin, taskInput(projectId));
    await executeProjectCommand(lead, { operation: "link_task", projectId, id, taskId });
    await saveTask(contributor, taskInput(projectId, { status: "blocked" }), taskId);
    expect((await milestone(id)).tasks[0]?.status).toBe("blocked");
    await expect(
      db.update(projectTask).set({ projectId: second }).where(eq(projectTask.id, taskId)),
    ).rejects.toThrow("project_milestone_task_task_fk");
    const failAudit = vi
      .spyOn(audit, "recordWorkspaceActivity")
      .mockRejectedValueOnce(new Error("audit failed"));
    try {
      await expect(saveTask(admin, taskInput(second), taskId)).rejects.toThrow("audit failed");
      expect((await getTask(admin, taskId)).projectId).toBe(projectId);
      expect((await milestone(id)).tasks).toHaveLength(1);
    } finally {
      failAudit.mockRestore();
    }
    await saveTask(admin, taskInput(second), taskId);
    expect((await getTask(admin, taskId)).projectId).toBe(second);
    expect((await milestone(id)).tasks).toEqual([]);
    expect(
      await db.select().from(activity).where(eq(activity.verb, "milestone_task_unlinked")),
    ).toMatchObject([
      {
        subjectId: projectId,
        actorId: admin,
        payload: { changes: { taskId: { previous: taskId, next: null } } },
      },
    ]);
  });

  describe("audits task edits", () => {
    const taskAudit = async (taskId: string) =>
      (await db.select().from(activity).where(eq(activity.subjectId, taskId))).filter(
        (row) => row.verb !== "created",
      );

    it("records a status change with its old and new value", async () => {
      const taskId = await saveTask(admin, taskInput(projectId));
      await saveTask(contributor, taskInput(projectId, { status: "in_progress" }), taskId);
      expect(await taskAudit(taskId)).toMatchObject([
        {
          actorId: contributor,
          subjectType: "task",
          verb: "status_changed",
          payload: {
            fields: ["status"],
            changes: { status: { previous: "todo", next: "in_progress" } },
          },
        },
      ]);
    });

    it.each([
      ["title", "Confidential new title"],
      ["description", "Confidential new description"],
      ["priority", "high"],
      ["dueDate", "2026-11-20"],
    ])("records a changed %s by name, without its value", async (field, value) => {
      const taskId = await saveTask(admin, taskInput(projectId));
      await saveTask(contributor, taskInput(projectId, { [field]: value }), taskId);
      const rows = await taskAudit(taskId);
      expect(rows).toMatchObject([
        { actorId: contributor, subjectType: "task", verb: "updated", payload: { changes: {} } },
      ]);
      expect(rows[0]?.payload.fields).toEqual([field]);
      expect(JSON.stringify(rows)).not.toContain(value);
      expect(JSON.stringify(rows)).not.toContain("Private task");
    });

    it("records every kind of change made in one edit, and clearing a value", async () => {
      const taskId = await saveTask(admin, taskInput(projectId, { dueDate: "2026-11-20" }));
      await saveTask(
        admin,
        taskInput(projectId, { status: "blocked", title: "Renamed", assigneeId: contributor }),
        taskId,
      );
      const rows = await taskAudit(taskId);
      expect(rows.map((row) => row.verb).sort()).toEqual([
        "ownership_changed",
        "status_changed",
        "updated",
      ]);
      expect(rows.find((row) => row.verb === "updated")?.payload.fields).toEqual([
        "title",
        "dueDate",
      ]);
    });

    it("records nothing when an edit changes nothing", async () => {
      const input = taskInput(projectId, { description: "Same", dueDate: "2026-11-20" });
      const taskId = await saveTask(admin, input);
      await saveTask(admin, input, taskId);
      expect(await taskAudit(taskId)).toEqual([]);
    });

    it.each([
      ["status_changed", { status: "blocked" }],
      ["updated", { title: "Renamed" }],
    ])("keeps the old task when the %s audit fails", async (verb, change) => {
      const taskId = await saveTask(admin, taskInput(projectId));
      const record = audit.recordWorkspaceActivity;
      const failAudit = vi
        .spyOn(audit, "recordWorkspaceActivity")
        .mockImplementation(async (...args) => {
          if (args[4] === verb) throw new Error("audit failed");
          return record(...args);
        });
      try {
        await expect(
          saveTask(admin, taskInput(projectId, change as Record<string, string>), taskId),
        ).rejects.toThrow("audit failed");
      } finally {
        failAudit.mockRestore();
      }
      expect(await getTask(admin, taskId)).toMatchObject({ status: "todo", title: "Private task" });
      expect(await taskAudit(taskId)).toEqual([]);
    });
  });

  it("publishes and edits reports chronologically, preserving author, reporting date and accountability", async () => {
    const id = await executeProjectCommand(contributor, { ...update, projectId });
    const newer = await executeProjectCommand(lead, {
      ...update,
      projectId,
      summary: "Second report",
    });
    const records = (await getProjectExecution(contributor, projectId)).updates;
    expect(records.map((row) => [row.id, row.canEdit])).toEqual([
      [newer, false],
      [id, true],
    ]);
    const old = records.find((row) => row.id === id);
    if (!old) throw new Error("Missing published update.");
    const change = {
      ...update,
      ...version(old),
      operation: "edit_update",
      projectId,
      summary: "Revised progress",
    } as const;
    await expect(executeProjectCommand(contributor, { ...change, periodEnd: "" })).rejects.toThrow(
      "both reporting dates",
    );
    await executeProjectCommand(contributor, change);
    await expect(executeProjectCommand(contributor, change)).rejects.toThrow("changed");
    const revised = (await getProjectExecution(lead, projectId)).updates[1];
    expect(revised).toMatchObject({
      id,
      authorId: contributor,
      authorName: "Update author",
      reportedAt: old.reportedAt,
      createdAt: old.createdAt,
      summary: change.summary,
    });
    if (!revised) throw new Error("Missing revised update.");
    await setProjectMember(admin, projectId, contributor, "viewer");
    await expect(
      executeProjectCommand(contributor, { ...change, ...version(revised) }),
    ).rejects.toThrow(WorkspaceAccessError);
    await executeProjectCommand(lead, {
      ...change,
      ...version(revised),
      summary: "Manager correction",
    });
    expect((await getProjectExecution(contributor, projectId)).updates[1]).toMatchObject({
      authorId: contributor,
      reportedAt: old.reportedAt,
      canEdit: false,
      summary: "Manager correction",
    });
    expect(await db.select().from(activity).where(eq(activity.verb, "update_edited"))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ actorId: contributor }),
        expect.objectContaining({ actorId: lead }),
      ]),
    );
  });

  it("records and edits typed outcomes on an active project and orders by outcome date", async () => {
    const early = await executeProjectCommand(lead, { ...outcome, projectId });
    await expect(
      executeProjectCommand(lead, { ...outcome, projectId, evidenceUrl: "javascript:alert(1)" }),
    ).rejects.toThrow();
    await executeProjectCommand(admin, {
      ...outcome,
      projectId,
      category: "deployment",
      outcomeDate: "2026-11-14",
    });
    const { outcomes } = await getProjectExecution(spectator, projectId);
    expect(outcomes.map((row) => row.category)).toEqual(["deployment", "prototype_completed"]);
    const old = outcomes.find((row) => row.id === early);
    if (!old) throw new Error("Missing outcome fixture.");
    await executeProjectCommand(admin, {
      ...outcome,
      ...version(old),
      operation: "edit_outcome",
      projectId,
      category: "research_deliverable",
      evidenceUrl: "",
    });
    expect((await getProjectExecution(spectator, projectId)).outcomes[1]).toMatchObject({
      id: early,
      recordedBy: lead,
      recorderName: "Execution lead",
      evidenceUrl: null,
      category: "research_deliverable",
    });
    await expect(
      db
        .update(projectOutcome)
        .set({ evidenceUrl: "file:///tmp/evidence" })
        .where(eq(projectOutcome.id, early)),
    ).rejects.toThrow("project_outcome_evidence_http");
  });

  it("scopes read projections, controls and all commands to the live project authority", async () => {
    const id = await createMilestone();
    const taskId = await saveTask(admin, taskInput(projectId));
    await executeProjectCommand(lead, { operation: "link_task", projectId, id, taskId });
    const updateId = await executeProjectCommand(contributor, { ...update, projectId });
    const outcomeId = await executeProjectCommand(lead, { ...outcome, projectId });
    const visible = await getProjectExecution(lead, projectId);
    const posted = visible.updates.find((row) => row.id === updateId);
    const recorded = visible.outcomes.find((row) => row.id === outcomeId);
    if (!posted || !recorded) throw new Error("Missing execution fixtures.");
    const m = version(await milestone(id));
    const writes: ProjectExecutionCommand[] = [
      { operation: "create_milestone", projectId, title: "Denied checkpoint" },
      { operation: "edit_milestone", projectId, ...m, title: "Denied", status: "cancelled" },
      { operation: "move_milestone", projectId, ...m, direction: "down" },
      { operation: "archive_milestone", projectId, ...m },
      { operation: "link_task", projectId, id, taskId },
      { operation: "unlink_task", projectId, id, taskId },
      { ...update, projectId },
      { ...update, projectId, ...version(posted), operation: "edit_update" },
      { ...outcome, projectId },
      { ...outcome, projectId, ...version(recorded), operation: "edit_outcome" },
    ];
    for (const actor of [spectator, outsider, leadership])
      for (const command of writes)
        await expect(executeProjectCommand(actor, command)).rejects.toThrow(WorkspaceAccessError);
    for (const command of writes.filter(
      ({ operation }) => !["publish_update", "edit_update"].includes(operation),
    ))
      await expect(executeProjectCommand(contributor, command)).rejects.toThrow(
        WorkspaceAccessError,
      );
    const other = await executeProjectCommand(lead, { ...update, projectId });
    const foreignReport = (await getProjectExecution(lead, projectId)).updates.find(
      (row) => row.id === other,
    );
    if (!foreignReport) throw new Error("Missing manager update.");
    await expect(
      executeProjectCommand(contributor, {
        ...update,
        ...version(foreignReport),
        operation: "edit_update",
        projectId,
      }),
    ).rejects.toThrow(WorkspaceAccessError);
    await expect(getProjectExecution(outsider, projectId)).rejects.toThrow(WorkspaceAccessError);
    await expect(getProjectExecution(spectator, second)).rejects.toThrow(WorkspaceAccessError);
    expect(await listTasks(outsider, { projectId })).toEqual([]);
    expect((await getTeamBoard(outsider, dev)).tasks).toEqual([]);
    for (const actor of [spectator, leadership])
      expect(await getProjectExecution(actor, projectId)).toMatchObject({
        canManage: false,
        canPublish: false,
        taskChoices: [],
        milestones: [{ id, tasks: [{ id: taskId }] }],
      });
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, spectator));
    await expect(getProjectExecution(spectator, projectId)).rejects.toThrow(WorkspaceAccessError);
    await archiveProject(admin, projectId);
    expect(await getProjectExecution(admin, projectId)).toMatchObject({
      canManage: false,
      canPublish: false,
      milestones: [{ id, tasks: [] }],
    });
    await expect(executeProjectCommand(admin, { ...outcome, projectId })).rejects.toThrow(
      WorkspaceAccessError,
    );
  });

  it.each(["contributor", "manager"])(
    "denies a queued %s write after membership revocation",
    async (role) => {
      const pool = new Pool({
        connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
      });
      const blocker = await pool.connect();
      const pending: Promise<unknown>[] = [];
      try {
        await blocker.query("BEGIN");
        await blocker.query("select id from project where id=$1 for update", [projectId]);
        const waitForBlocked = async (count: number) => {
          for (let retry = 0; retry < 100; retry++) {
            const { rows } = await pool.query(
              "select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%project%'",
            );
            if ((rows[0]?.n ?? 0) >= count) return;
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          throw new Error("Expected project lock queue.");
        };
        if (role === "manager")
          await blocker.query(
            "insert into project_membership(project_id,member_id,role) values($1,$2,'lead')",
            [projectId, leadership],
          );
        const actor = role === "manager" ? lead : contributor;
        const revoke = setProjectMember(admin, projectId, actor, "none");
        pending.push(revoke);
        await waitForBlocked(1);
        const result = executeProjectCommand(
          actor,
          role === "manager" ? { ...outcome, projectId } : { ...update, projectId },
        ).catch((error: unknown) => error);
        pending.push(result);
        await waitForBlocked(2);
        await blocker.query("COMMIT");
        await revoke;
        expect(await result).toBeInstanceOf(WorkspaceAccessError);
        expect(await db.select().from(projectUpdate)).toEqual([]);
        expect(await db.select().from(projectOutcome)).toEqual([]);
      } finally {
        await blocker.query("ROLLBACK");
        await Promise.allSettled(pending);
        blocker.release();
        await pool.end();
      }
    },
    10000,
  );

  it("commits identifier-only activity and rolls back all record types and links when auditing fails", async () => {
    const id = await createMilestone();
    const taskId = await saveTask(admin, taskInput(projectId));
    const m = version(await milestone(id));
    const failed = vi
      .spyOn(audit, "recordWorkspaceActivity")
      .mockRejectedValue(new Error("audit failed"));
    const commands: ProjectExecutionCommand[] = [
      { operation: "create_milestone", projectId, title: "Another private checkpoint" },
      { operation: "edit_milestone", projectId, ...m, title: "New text", status: "completed" },
      { operation: "link_task", projectId, id, taskId },
      { ...update, projectId },
      { ...outcome, projectId },
    ];
    try {
      for (const command of commands)
        await expect(executeProjectCommand(lead, command)).rejects.toThrow("audit failed");
      expect(await db.select().from(projectMilestone)).toMatchObject([
        { id, status: "planned", title: "Private checkpoint" },
      ]);
      expect(await db.select().from(projectMilestoneTask)).toEqual([]);
      expect(await db.select().from(projectUpdate)).toEqual([]);
      expect(await db.select().from(projectOutcome)).toEqual([]);
    } finally {
      failed.mockRestore();
    }
    for (const command of commands.slice(2)) await executeProjectCommand(lead, command);
    const rows = await db.select().from(activity).where(eq(activity.subjectId, projectId));
    expect(rows.find((row) => row.verb === "milestone_task_linked")).toMatchObject({
      actorId: lead,
      organizationId: null,
      payload: { changes: { taskId: { previous: null, next: taskId } } },
    });
    expect(JSON.stringify(rows)).not.toMatch(
      /Private checkpoint|Private task|Private reported progress|Private blocker|Private next steps|Private result|https:\/\//,
    );
  });

  it("renders scoped execution sections and enforces the action session and request origin", async () => {
    const id = await createMilestone("Visible checkpoint");
    const taskId = await saveTask(admin, taskInput(projectId, { title: "Canonical task" }));
    await executeProjectCommand(lead, { operation: "link_task", projectId, id, taskId });
    const form = new FormData();
    form.set("operation", "publish_update");
    form.set("projectId", projectId);
    form.set("summary", "Published through action");
    auth.actor = "";
    expect(await projectExecutionAction({}, form)).toHaveProperty("error");
    auth.actor = spectator;
    expect(await projectExecutionAction({}, form)).toHaveProperty("error");
    auth.actor = contributor;
    auth.origin = "https://unrelated.example.com";
    expect(await projectExecutionAction({}, form)).toHaveProperty("error");
    auth.origin = "https://bum.example.com";
    expect(await projectExecutionAction({}, form)).toEqual({ success: true });
    const params = Promise.resolve({ projectId });
    auth.actor = spectator;
    const viewer = renderToStaticMarkup(await ProjectPage({ params }));
    expect(viewer).toContain("Visible checkpoint");
    expect(viewer).toContain(`href="#task-${taskId}"`);
    expect(viewer).toContain("Published through action");
    expect(viewer).toContain("Task completion");
    expect(viewer).not.toMatch(/New milestone|Post update|Record outcome|Edit update|Link task/);
    auth.actor = outsider;
    await expect(ProjectPage({ params })).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });
});
