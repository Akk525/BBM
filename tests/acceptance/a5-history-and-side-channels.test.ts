// Adapted from Claude’s independent Cycle 01 acceptance suite (reviewed 3644cf4).
// Independent acceptance: historical integrity, archival preservation, and residual side channels.
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { meetingTaskReview, projectMilestoneTask, workspaceDecision } from "@/db/schema";
import {
  archiveDecision,
  archiveMeeting,
  getMeetingWorkspace,
  listDecisions,
  publishBoardTask,
  saveDecision,
  setTaskReview,
} from "@/lib/meetings/service";
import { executeProjectCommand, getProjectExecution } from "@/lib/workspace/project-execution";
import {
  archiveProject,
  archiveTask,
  saveTask,
  setProjectTeam,
  setTaskStatus,
} from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  SENT,
  type World,
  activityCount,
  failure,
  preview,
  rawPool,
  task,
  waitForLockWaiters,
  world,
} from "./fixture";

let w: World;
beforeEach(async () => {
  w = await world();
}, 30000);

describe("A15 historical integrity", () => {
  it("archived reviewed tasks keep UUID, status-at-review and authorized visibility; review can be removed", async () => {
    await publishBoardTask(w.ldr, await preview(w.R));
    await setTaskStatus(w.adm, w.R, "blocked");
    await setTaskReview(w.ldr, { meetingId: w.M2, taskId: w.R, operation: "add" });
    await setTaskStatus(w.adm, w.R, "done");
    await archiveTask(w.adm, w.R);
    const ws = await getMeetingWorkspace(w.ldr, w.M2);
    const reviewed = ws.reviewed.find((t) => t.id === w.R);
    expect(reviewed).toMatchObject({ id: w.R, statusAtReview: "blocked", status: "done" });
    expect(reviewed?.archivedAt).not.toBeNull();
    // An Operations lead who cannot read project P sees no reviewed entry (independent task authorization).
    expect((await getMeetingWorkspace(w.opl, w.M2)).reviewed.map((t) => t.id)).not.toContain(w.R);
    await setTaskReview(w.ldr, { meetingId: w.M2, taskId: w.R, operation: "remove" });
    expect(
      await db.select().from(meetingTaskReview).where(eq(meetingTaskReview.taskId, w.R)),
    ).toEqual([]);
  }, 30000);

  it("Operations lead archives a board meeting; decisions, reviews, tasks, provenance and audit survive; OPM cannot", async () => {
    await publishBoardTask(w.ldr, await preview(w.R));
    await setTaskReview(w.ldr, { meetingId: w.M2, taskId: w.R, operation: "add" });
    const D2 = await saveDecision(w.ldr, {
      meetingId: w.M2,
      title: "Acc successor",
      rationale: "x",
      supersedesDecisionId: w.D1,
    });
    const auditBefore = await activityCount();
    expect(await failure(archiveMeeting(w.opm, w.M1))).toMatchObject({
      name: "WorkspaceAccessError",
    });
    await archiveMeeting(w.opl, w.M1);
    await archiveMeeting(w.opl, w.M2);
    expect(await activityCount()).toBe(auditBefore + 2);
    const ws1 = await getMeetingWorkspace(w.ldr, w.M1);
    expect(ws1.record.archivedAt).not.toBeNull();
    expect(ws1.decisions.map((d) => d.record.id)).toContain(w.D1);
    expect(ws1.decisions.find((d) => d.record.id === w.D1)).toMatchObject({
      superseded: true,
      supersededById: D2,
    });
    expect(ws1.actionItems.map((t) => t.id)).toContain(w.R);
    expect(ws1.canManage).toBe(false);
    const ws2 = await getMeetingWorkspace(w.ldr, w.M2);
    expect(ws2.reviewed.map((t) => t.id)).toContain(w.R);
    expect((await task(w.R)).meetingId).toBe(w.M1);
    // Writes on archived meetings are refused, including reviews and new action items.
    expect(
      await failure(setTaskReview(w.ldr, { meetingId: w.M2, taskId: w.O, operation: "add" })),
    ).toMatchObject({ name: "WorkspaceAccessError" });
    expect(
      await failure(
        saveTask(w.ldr, {
          ...w.base,
          meetingId: w.M1,
          teamId: w.dev,
          projectId: w.P,
          title: "x",
          description: "",
        }),
      ),
    ).toMatchObject({ name: "WorkspaceAccessError" });
    // Restricted items from an archived meeting can no longer be published (recorded as a limitation).
    const stranded = await failure(publishBoardTask(w.adm, await preview(w.RV)));
    expect(ws1.archivedPublicationUnavailable).toBe(true);
    expect((await getMeetingWorkspace(w.opm, w.M1)).archivedPublicationUnavailable).toBe(false);

    expect(stranded.name).toBe("WorkspaceAccessError");
    // Board readers still list archived-meeting decisions by meeting; the global register hides archived meetings.
    expect((await listDecisions(w.ldr)).map((d) => d.record.id)).not.toContain(w.D1);
  }, 30000);

  it("supersession lineage survives decision archival in both directions", async () => {
    const D2 = await saveDecision(w.ldr, {
      meetingId: w.M2,
      title: "Acc successor",
      rationale: "x",
      supersedesDecisionId: w.D1,
    });
    await archiveDecision(w.ldr, D2);
    const d1 = (await listDecisions(w.ldr, w.M1)).find((d) => d.record.id === w.D1);
    expect(d1).toMatchObject({ superseded: true, supersededById: D2 });
    const d2 = (await listDecisions(w.ldr, w.M2)).find((d) => d.record.id === D2);
    expect(d2?.record.supersedesDecisionId).toBe(w.D1);
    expect(d2?.record.archivedAt).not.toBeNull();
  }, 30000);

  it("milestone and project archival retain association rows (presentation limitation only)", async () => {
    await publishBoardTask(w.ldr, await preview(w.R));
    await executeProjectCommand(w.pl, {
      projectId: w.P,
      operation: "link_task",
      id: w.MS,
      taskId: w.R,
    });
    const ms = (await getProjectExecution(w.pl, w.P)).milestones[0];
    await executeProjectCommand(w.pl, {
      projectId: w.P,
      operation: "archive_milestone",
      id: w.MS,
      expectedUpdatedAt: ms?.updatedAt.toISOString(),
    });
    expect(
      await db.select().from(projectMilestoneTask).where(eq(projectMilestoneTask.taskId, w.R)),
    ).toHaveLength(1);
    await archiveProject(w.adm, w.P);
    expect(
      await db.select().from(projectMilestoneTask).where(eq(projectMilestoneTask.taskId, w.R)),
    ).toHaveLength(1);
    const view = await getProjectExecution(w.pl, w.P);
    expect(view.milestones.map((m) => m.tasks.length)).toEqual([0]);
  }, 30000);

  it("preserves an unknown historical date during service and form-shaped corrections", async () => {
    const pool = rawPool();
    try {
      await pool.query(
        "update workspace_decision set decided_on=null, created_at='2025-12-01' where id=$1",
        [w.D1],
      );
    } finally {
      await pool.end();
    }
    const displayed = (await listDecisions(w.ldr, w.M1)).find(
      (d) => d.record.id === w.D1,
    )?.decidedOn;
    await saveDecision(
      w.ldr,
      { meetingId: w.M1, title: "Acc corrected title only", rationale: "x" },
      w.D1,
    );
    const [stored] = await db
      .select()
      .from(workspaceDecision)
      .where(eq(workspaceDecision.id, w.D1));
    expect(displayed).toBeNull();
    expect(stored).toMatchObject({ id: w.D1, decidedOn: null });
    await saveDecision(
      w.ldr,
      { meetingId: w.M1, title: "Form correction", rationale: "x", decidedOn: "" },
      w.D1,
    );
    expect(
      (await listDecisions(w.ldr, w.M1)).find((d) => d.record.id === w.D1)?.decidedOn,
    ).toBeNull();
  }, 30000);
  it("only records a supplied date, preserves it on correction, and explicitly clears it", async () => {
    const details = {
      meetingId: w.M1,
      title: "New decision",
      rationale: "Recorded in discussion.",
    };
    const undated = await saveDecision(w.ldr, details);
    const known = await saveDecision(w.ldr, { ...details, decidedOn: "2026-01-09" });
    await saveDecision(w.ldr, { ...details, title: "Corrected", decidedOn: "" }, known);
    const decisions = () => listDecisions(w.ldr, w.M1);
    const dateOf = async (id: string) =>
      (await decisions()).find((d) => d.record.id === id)?.decidedOn;
    expect(await dateOf(undated)).toBeNull();
    expect(await dateOf(known)).toBe("2026-01-09");
    await saveDecision(w.ldr, { ...details, decidedOn: "2026-01-11" }, known);
    expect(await dateOf(known)).toBe("2026-01-11");
    await expect(
      saveDecision(w.ldr, { ...details, decidedOn: "2026-01-11", clearDecisionDate: "on" }, known),
    ).rejects.toThrow("Choose a new decision date or clear");
    await saveDecision(w.ldr, { ...details, clearDecisionDate: "on" }, known);
    expect(await dateOf(known)).toBeNull();
  }, 30000);
});

describe("A16 residual side channels", () => {
  it("rejects hidden and unknown task IDs before a protected project lock is released", async () => {
    const pool = rawPool();
    const blocker = await pool.connect();
    const unknown = randomUUID();
    let pending: Promise<unknown> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await blocker.query("begin");
      const {
        rows: [backend],
      } = await blocker.query("select pg_backend_pid() as pid");
      await blocker.query("select id from project where id=$1 for update", [w.P]);
      const denied = async () => {
        const operations = [
          (id: string) => setTaskStatus(w.pc, id, "done", "todo"),
          (id: string) =>
            saveTask(w.pc, { ...w.base, teamId: w.dev, projectId: w.P, title: "Edited task" }, id),
          (id: string) => archiveTask(w.pc, id),
          (id: string) => setTaskReview(w.opl, { meetingId: w.M2, taskId: id, operation: "add" }),
        ];
        for (const operation of operations) {
          const absent = await failure(operation(unknown));
          expect(absent.name).toBe("WorkspaceAccessError");
          expect(await failure(operation(w.R))).toEqual(absent);
        }
        expect(
          await failure(
            saveDecision(w.pc, {
              meetingId: w.M1,
              title: "Denied",
              rationale: "x",
              projectId: w.P,
            }),
          ),
        ).toMatchObject({ name: "WorkspaceAccessError" });
      };
      pending = denied();
      await Promise.race([
        pending,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("An inaccessible write waited on the protected project lock.")),
            4000,
          );
        }),
      ]);
      const waiters = await pool.query(
        "select count(*)::int as n from pg_stat_activity where $1 = any(pg_blocking_pids(pid))",
        [backend.pid],
      );
      expect(waiters.rows[0]?.n).toBe(0);
      const allowed = setTaskStatus(w.pc, w.O, "done");
      pending = allowed;
      await waitForLockWaiters(pool, 1);
      await blocker.query("commit");
      await allowed;
    } finally {
      clearTimeout(timer);
      await blocker.query("rollback");
      if (pending) await Promise.allSettled([pending]);
      blocker.release();
      await pool.end();
    }
  }, 20000);

  it("documented vertical-removal inference: a non-board project lead learns a hidden dependency exists", async () => {
    // Research participates in P; the only Research task in P is a restricted board item.
    const hidden = await saveTask(w.adm, {
      ...w.base,
      meetingId: w.M1,
      teamId: w.res,
      projectId: w.P,
      title: SENT.task,
      description: "",
    });
    await archiveTask(w.adm, w.VT); // remove the visible Research task
    const blocked = await failure(setProjectTeam(w.pl, w.P, w.res, false));
    await archiveTask(w.adm, hidden);
    const blockedByArchived = await failure(setProjectTeam(w.pl, w.P, w.res, false));
    expect(blocked.message).toBe(blockedByArchived.message);
    expect(blocked.message).not.toMatch(/restricted|board|ACCSENT/i);
  }, 30000);
});
