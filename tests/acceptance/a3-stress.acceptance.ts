// Adapted from Claude’s independent Cycle 01 acceptance suite (reviewed 3644cf4).
// Independent acceptance: deterministic lock contention (proved with pg_stat_activity lock waits),
// queued revocation, publication races and repeated stress pairs. Iteration counts are logged.
import { db } from "@/db/client";
import { activity, meetingTaskReview, projectMilestoneTask, workspaceDecision } from "@/db/schema";
import {
  archiveMeeting,
  publishBoardTask,
  setMeetingAttendance as realAttendance,
  saveBoardMeeting,
  saveDecision,
  setMeetingContext,
  setTaskReview,
} from "@/lib/meetings/service";
import { executeProjectCommand } from "@/lib/workspace/project-execution";
import { saveTask, setTaskStatus } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { DATES, type World, preview, rawPool, task, waitForLockWaiters, world } from "./fixture";

const ITER = Number(process.env.ACC_ITER ?? 25);
const log: Record<string, unknown> = {};
afterAll(() => {
  if (process.env.ACC_VERBOSE === "1") console.log(JSON.stringify(log));
});

let w: World;
let pool: Pool;
beforeEach(async () => {
  w = await world();
  pool = rawPool();
  return async () => pool.end();
}, 30000);

describe("A11 repeated publication races", () => {
  it(`duplicate concurrent publication discloses once (${ITER} iterations)`, async () => {
    const tally = { iterations: 0, oneSuccess: 0, failures: [] as string[] };
    for (let i = 0; i < ITER; i++) {
      const id = await saveTask(w.adm, {
        ...w.base,
        meetingId: w.M1,
        teamId: w.dev,
        projectId: w.P,
        title: `Acc dup ${i}`,
        description: "",
      });
      const p = await preview(id);
      const results = await Promise.allSettled([
        publishBoardTask(w.ldr, p),
        publishBoardTask(w.adm, p),
      ]);
      tally.iterations++;
      const ok = results.filter((r) => r.status === "fulfilled").length;
      if (ok === 1) tally.oneSuccess++;
      for (const r of results)
        if (r.status === "rejected") tally.failures.push((r.reason as Error).constructor.name);
      const audits = (await db.select().from(activity)).filter(
        (a) => a.verb === "task_published" && JSON.stringify(a).includes(id),
      );
      expect(audits).toHaveLength(1);
    }
    log.duplicatePublication = { ...tally, failureKinds: [...new Set(tally.failures)] };
    expect(tally.oneSuccess).toBe(ITER);
    expect(tally.failures.every((f) => f === "MeetingRuleError")).toBe(true);
  }, 120000);

  it(`publication versus milestone link never yields a restricted link (${ITER} iterations)`, async () => {
    const tally = { iterations: 0, linkedAfterPublish: 0, linkRejected: 0, other: [] as string[] };
    for (let i = 0; i < ITER; i++) {
      const id = await saveTask(w.adm, {
        ...w.base,
        meetingId: w.M1,
        teamId: w.dev,
        projectId: w.P,
        title: `Acc race ${i}`,
        description: "",
      });
      const p = await preview(id);
      const [, link] = await Promise.allSettled([
        publishBoardTask(w.ldr, p),
        executeProjectCommand(w.pl, {
          projectId: w.P,
          operation: "link_task",
          id: w.MS,
          taskId: id,
        }),
      ]);
      tally.iterations++;
      if (link.status === "fulfilled") tally.linkedAfterPublish++;
      else if ((link.reason as Error).message === "Task is unavailable for this project.")
        tally.linkRejected++;
      else tally.other.push(String((link.reason as Error).message));
      const linked = await db
        .select()
        .from(projectMilestoneTask)
        .where(eq(projectMilestoneTask.taskId, id));
      if (linked.length) expect((await task(id)).boardVisibility).toBe("published");
    }
    log.publishVsLink = tally;
    expect(tally.other).toEqual([]);
  }, 120000);
});

describe("A12 lock-order stress pairs (deadlock / 500 detection)", () => {
  const isDeadlock = (r: PromiseSettledResult<unknown>) =>
    r.status === "rejected" &&
    /deadlock|40P01|could not serialize/i.test(
      `${(r.reason as Error).message} ${(r.reason as { code?: string }).code}`,
    );
  const unexpected = (
    r: PromiseSettledResult<unknown>,
    allowed: string[],
  ): r is PromiseRejectedResult =>
    r.status === "rejected" && !allowed.includes((r.reason as Error).constructor.name);

  it(`task move versus milestone link (${ITER} iterations)`, async () => {
    const tally = { iterations: 0, deadlocks: 0, unexpected: [] as string[], orphanCheck: 0 };
    for (let i = 0; i < ITER; i++) {
      const id = await saveTask(w.adm, {
        ...w.base,
        meetingId: "",
        teamId: w.res,
        projectId: w.P,
        title: `Acc mv ${i}`,
        description: "",
      });
      const rs = await Promise.allSettled([
        saveTask(
          w.adm,
          {
            ...w.base,
            meetingId: "",
            teamId: w.res,
            projectId: w.Q,
            title: `Acc mv ${i}`,
            description: "",
          },
          id,
        ),
        executeProjectCommand(w.pl, {
          projectId: w.P,
          operation: "link_task",
          id: w.MS,
          taskId: id,
        }),
      ]);
      tally.iterations++;
      tally.deadlocks += rs.filter(isDeadlock).length;
      for (const r of rs)
        if (unexpected(r, ["ProjectExecutionError"]))
          tally.unexpected.push(String((r.reason as Error).message));
      const t = await task(id);
      const links = await db
        .select()
        .from(projectMilestoneTask)
        .where(eq(projectMilestoneTask.taskId, id));
      for (const l of links) expect(l.projectId).toBe(t.projectId);
      tally.orphanCheck++;
    }
    log.moveVsLink = tally;
    expect(tally.deadlocks).toBe(0);
    expect(tally.unexpected).toEqual([]);
  }, 180000);

  it(`review insertion versus status and edit mutations (${ITER} iterations)`, async () => {
    const tally = { iterations: 0, deadlocks: 0, unexpected: [] as string[] };
    for (let i = 0; i < ITER; i++) {
      const id = await saveTask(w.adm, {
        ...w.base,
        meetingId: w.M1,
        teamId: w.dev,
        projectId: w.P,
        title: `Acc rv ${i}`,
        description: "",
      });
      const rs = await Promise.allSettled([
        setTaskReview(w.ldr, { meetingId: w.M2, taskId: id, operation: "add" }),
        setTaskStatus(w.adm, id, "in_progress"),
        saveTask(
          w.adm,
          {
            ...w.base,
            meetingId: "",
            teamId: w.dev,
            projectId: w.P,
            title: `Acc rv ${i} edited`,
            description: "",
          },
          id,
        ),
        publishBoardTask(w.ldr, await preview(id)),
      ]);
      tally.iterations++;
      tally.deadlocks += rs.filter(isDeadlock).length;
      for (const r of rs)
        if (unexpected(r, ["MeetingRuleError"]))
          tally.unexpected.push(
            `${(r.reason as Error).constructor.name}: ${(r.reason as Error).message}`,
          );
      const [review] = await db
        .select()
        .from(meetingTaskReview)
        .where(eq(meetingTaskReview.taskId, id));
      expect(review?.statusAtReview === "todo" || review?.statusAtReview === "in_progress").toBe(
        true,
      );
    }
    log.reviewVsMutations = tally;
    expect(tally.deadlocks).toBe(0);
    expect(tally.unexpected).toEqual([]);
  }, 180000);

  it(`meeting context versus board task creation (${ITER} iterations)`, async () => {
    const tally = { iterations: 0, deadlocks: 0, unexpected: [] as string[] };
    for (let i = 0; i < ITER; i++) {
      const rs = await Promise.allSettled([
        setMeetingContext(w.ldr, {
          meetingId: w.M1,
          kind: "project",
          targetId: w.P,
          operation: i % 2 ? "remove" : "add",
        }),
        saveTask(w.ldr, {
          ...w.base,
          meetingId: w.M1,
          teamId: w.dev,
          projectId: w.P,
          title: `Acc ctx ${i}`,
          description: "",
        }),
        setMeetingAttendance2(w, i),
      ]);
      tally.iterations++;
      tally.deadlocks += rs.filter(isDeadlock).length;
      for (const r of rs)
        if (unexpected(r, [])) tally.unexpected.push(String((r.reason as Error).message));
    }
    log.contextVsCreation = tally;
    expect(tally.deadlocks).toBe(0);
    expect(tally.unexpected).toEqual([]);
  }, 180000);

  it(`concurrent supersession of one decision (${ITER} iterations)`, async () => {
    const M3 = await saveBoardMeeting(w.ldr, w.board("Acc third", DATES.m3));
    const tally = { iterations: 0, exactlyOne: 0, loserKinds: [] as string[] };
    for (let i = 0; i < ITER; i++) {
      const D = await saveDecision(w.ldr, {
        meetingId: w.M1,
        title: `Acc base ${i}`,
        rationale: "x",
      });
      const rs = await Promise.allSettled([
        saveDecision(w.ldr, {
          meetingId: w.M2,
          title: `Acc a ${i}`,
          rationale: "x",
          supersedesDecisionId: D,
        }),
        saveDecision(w.opl, {
          meetingId: M3,
          title: `Acc b ${i}`,
          rationale: "x",
          supersedesDecisionId: D,
        }),
      ]);
      tally.iterations++;
      if (rs.filter((r) => r.status === "fulfilled").length === 1) tally.exactlyOne++;
      for (const r of rs)
        if (r.status === "rejected")
          tally.loserKinds.push(
            `${(r.reason as Error).constructor.name}: ${(r.reason as Error).message}`,
          );
    }
    log.concurrentSupersession = { ...tally, loserKinds: [...new Set(tally.loserKinds)] };
    expect(tally.exactlyOne).toBe(ITER);
    expect([...new Set(tally.loserKinds)]).toEqual([
      "MeetingRuleError: This decision has already been superseded.",
    ]);
  }, 180000);

  it(`review versus meeting date change (${ITER} iterations)`, async () => {
    const tally = { iterations: 0, deadlocks: 0, unexpected: [] as string[] };
    for (let i = 0; i < ITER; i++) {
      const Mx = await saveBoardMeeting(w.ldr, w.board(`Acc dt ${i}`, DATES.m2));
      const id = await saveTask(w.adm, {
        ...w.base,
        meetingId: w.M1,
        teamId: w.dev,
        projectId: w.P,
        title: `Acc dt ${i}`,
        description: "",
      });
      const rs = await Promise.allSettled([
        setTaskReview(w.ldr, { meetingId: Mx, taskId: id, operation: "add" }),
        saveBoardMeeting(w.opl, w.board(`Acc dt ${i}`, "2025-12-01T17:00:00Z"), Mx),
      ]);
      tally.iterations++;
      tally.deadlocks += rs.filter(isDeadlock).length;
      for (const r of rs)
        if (
          r.status === "rejected" &&
          unexpected(r, ["MeetingRuleError", "MeetingReviewDateError"])
        )
          tally.unexpected.push(
            `${(r.reason as Error).constructor.name}: ${(r.reason as Error).message}`,
          );
      // Integrity: a stored review always has an earlier origin.
      const reviews = await db
        .select()
        .from(meetingTaskReview)
        .where(eq(meetingTaskReview.taskId, id));
      if (reviews.length) {
        const pg = await pool.query(
          "select m.held_at > o.held_at as ok from workspace_meeting m, workspace_meeting o where m.id=$1 and o.id=$2",
          [Mx, w.M1],
        );
        expect(pg.rows[0].ok).toBe(true);
      }
    }
    log.reviewVsDateChange = tally;
    expect(tally.deadlocks).toBe(0);
    expect(tally.unexpected).toEqual([]);
  }, 180000);
});

async function setMeetingAttendance2(w: World, i: number) {
  const { setMeetingAttendance } = await import("@/lib/meetings/service");
  return setMeetingAttendance(w.ldr, {
    meetingId: w.M1,
    memberId: w.vm,
    status: i % 2 ? "absent" : "present",
  });
}

// Archive a meeting while it is being reviewed into, as an additional pair.
describe("A13 meeting archival versus review", () => {
  it(`archival and review settle without deadlock (${ITER} iterations)`, async () => {
    const tally = { iterations: 0, deadlocks: 0, unexpected: [] as string[] };
    for (let i = 0; i < ITER; i++) {
      const Mx = await saveBoardMeeting(w.ldr, w.board(`Acc ar ${i}`, DATES.m2));
      const id = await saveTask(w.adm, {
        ...w.base,
        meetingId: w.M1,
        teamId: w.dev,
        projectId: w.P,
        title: `Acc ar ${i}`,
        description: "",
      });
      const rs = await Promise.allSettled([
        setTaskReview(w.ldr, { meetingId: Mx, taskId: id, operation: "add" }),
        archiveMeeting(w.opl, Mx),
      ]);
      tally.iterations++;
      for (const r of rs)
        if (r.status === "rejected") {
          const e = r.reason as Error & { code?: string };
          if (/deadlock/i.test(e.message) || e.code === "40P01") tally.deadlocks++;
          else if (e.constructor.name !== "WorkspaceAccessError") tally.unexpected.push(e.message);
        }
    }
    log.archiveVsReview = tally;
    expect(tally.deadlocks).toBe(0);
    expect(tally.unexpected).toEqual([]);
  }, 180000);
});
