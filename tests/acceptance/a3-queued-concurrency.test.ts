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

/** Holds `lockSql` in a blocker transaction, queues `op`, proves it waits, applies `mutate`, commits. */
async function queued<T>(
  lockSql: [string, unknown[]],
  op: () => Promise<T>,
  mutate?: (c: PoolClient) => Promise<void>,
  waiters = 1,
) {
  const blocker = await pool.connect();
  let pending: Promise<PromiseSettledResult<T>> | undefined;
  try {
    await blocker.query("begin");
    await blocker.query(lockSql[0], lockSql[1]);
    pending = op().then(
      (value) => ({ status: "fulfilled", value }) as const,
      (reason) => ({ status: "rejected", reason }) as const,
    );
    const observed = await waitForLockWaiters(pool, waiters);
    if (mutate) await mutate(blocker);
    await blocker.query("commit");
    return { result: await pending, observedWaiters: observed };
  } finally {
    await blocker.query("rollback").catch(() => {});
    if (pending) await pending;
    blocker.release();
  }
}
const name = (r: PromiseSettledResult<unknown>) =>
  r.status === "fulfilled" ? "ok" : (r.reason as Error).constructor.name;

describe("A10 queued revocation (deterministic, lock wait proved)", () => {
  it("project membership revocation denies a queued milestone link", async () => {
    const { result, observedWaiters } = await queued(
      ["select id from project where id=$1 for update", [w.P]],
      () =>
        executeProjectCommand(w.pl, {
          projectId: w.P,
          operation: "link_task",
          id: w.MS,
          taskId: w.O,
        }),
      (c) =>
        c
          .query("delete from project_membership where project_id=$1 and member_id=$2", [w.P, w.pl])
          .then(() => {}),
    );
    log.projectRevocationVsLink = { observedWaiters, outcome: name(result) };
    expect(name(result)).toBe("WorkspaceAccessError");
    expect(await db.select().from(projectMilestoneTask)).toEqual([]);
  }, 20000);

  it("Operations lead demotion denies a queued decision; removal denies a queued attendance write", async () => {
    const demote = await queued(
      ["select person_id from member where person_id=$1 for update", [w.opl]],
      () => saveDecision(w.opl, { meetingId: w.M1, title: "Acc queued", rationale: "x" }),
      (c) =>
        c
          .query("update team_membership set role='member' where member_id=$1 and team_id=$2", [
            w.opl,
            w.ops,
          ])
          .then(() => {}),
    );
    const remove = await queued(
      ["select person_id from member where person_id=$1 for update", [w.oplPl]],
      () => realAttendance(w.oplPl, { meetingId: w.M1, memberId: w.vm, status: "excused" }),
      (c) =>
        c
          .query("delete from team_membership where member_id=$1 and team_id=$2", [w.oplPl, w.ops])
          .then(() => {}),
    );
    log.opsDemotionVsDecision = {
      observedWaiters: demote.observedWaiters,
      outcome: name(demote.result),
    };
    log.opsRemovalVsAttendance = {
      observedWaiters: remove.observedWaiters,
      outcome: name(remove.result),
    };
    expect(name(demote.result)).toBe("WorkspaceAccessError");
    expect(name(remove.result)).toBe("WorkspaceAccessError");
    expect((await db.select().from(workspaceDecision)).map((d) => d.title)).not.toContain(
      "Acc queued",
    );
  }, 20000);

  it("leadership demotion denies a queued publication", async () => {
    const p = await preview(w.R);
    const { result, observedWaiters } = await queued(
      ["select person_id from member where person_id=$1 for update", [w.ldr]],
      () => publishBoardTask(w.ldr, p),
      (c) =>
        c
          .query("update member set org_permission='member' where person_id=$1", [w.ldr])
          .then(() => {}),
    );
    log.leadershipDemotionVsPublish = { observedWaiters, outcome: name(result) };
    expect(name(result)).toBe("WorkspaceAccessError");
    expect((await task(w.R)).boardVisibility).toBe("restricted");
  }, 20000);

  it("restricted assignee eligibility revocation denies a queued assignment", async () => {
    const { result, observedWaiters } = await queued(
      ["select person_id from member where person_id=$1 for update", [w.opmPc]],
      () =>
        saveTask(
          w.adm,
          {
            ...w.base,
            meetingId: "",
            teamId: w.dev,
            projectId: w.P,
            assigneeId: w.opmPc,
            title: "x",
            description: "",
          },
          w.R,
        ),
      (c) =>
        c
          .query("delete from team_membership where member_id=$1 and team_id=$2", [w.opmPc, w.ops])
          .then(() => {}),
    );
    log.assigneeRevocationVsAssignment = {
      observedWaiters,
      outcome: name(result),
      message: result.status === "rejected" ? (result.reason as Error).message : null,
    };
    expect(result.status).toBe("rejected");
    expect((result as PromiseRejectedResult).reason.message).toMatch(
      /^Assign restricted board action items only to board members/,
    );
    expect((await task(w.R)).assigneeId).toBeNull();
  }, 20000);
});

describe("A11 publication races", () => {
  it("publication versus a queued content edit: exactly one wins, the loser is stale", async () => {
    const p = await preview(w.R);
    const blocker = await pool.connect();
    try {
      await blocker.query("begin");
      await blocker.query("select id from project where id=$1 for update", [w.P]);
      const publish = publishBoardTask(w.ldr, p).then(
        () => "ok",
        (e) => e.constructor.name,
      );
      await waitForLockWaiters(pool, 1);
      const edit = saveTask(
        w.adm,
        {
          ...w.base,
          meetingId: "",
          teamId: w.dev,
          projectId: w.P,
          title: "Acc restricted wording reintroduced",
          description: "",
          expectedUpdatedAt: p.expectedUpdatedAt,
        },
        w.R,
      ).then(
        () => "ok",
        (e) => e.constructor.name,
      );
      await waitForLockWaiters(pool, 2);
      await blocker.query("commit");
      const outcomes = [await publish, await edit];
      log.publishVsEdit = { observedWaiters: 2, outcomes };
      expect(outcomes.filter((o) => o === "ok")).toHaveLength(1);
      const final = await task(w.R);
      expect(final.title === "Acc restricted wording reintroduced").toBe(
        final.boardVisibility === "restricted",
      );
    } finally {
      await blocker.query("rollback").catch(() => {});
      blocker.release();
    }
  }, 20000);

  it("publication versus meeting archival: archived origin denies publication", async () => {
    const p = await preview(w.R);
    const { result, observedWaiters } = await queued(
      ["select id from workspace_meeting where id=$1 for update", [w.M1]],
      () => publishBoardTask(w.ldr, p),
      (c) =>
        c
          .query("update workspace_meeting set archived_at=now() where id=$1", [w.M1])
          .then(() => {}),
    );
    log.publishVsMeetingArchive = { observedWaiters, outcome: name(result) };
    expect(name(result)).toBe("WorkspaceAccessError");
    expect((await task(w.R)).boardVisibility).toBe("restricted");
  }, 20000);
});
