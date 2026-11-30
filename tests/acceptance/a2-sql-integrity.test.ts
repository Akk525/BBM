// Adapted from Claude’s independent Cycle 01 acceptance suite (reviewed 3644cf4).
// Independent acceptance: database guards exercised with raw SQL (no service layer).
import { randomUUID } from "node:crypto";
import { publishBoardTask } from "@/lib/meetings/service";
import { saveDecision } from "@/lib/meetings/service";
import type { PoolClient } from "pg";
import { beforeEach, describe, expect, it } from "vitest";
import { DATES, type World, preview, rawPool, world } from "./fixture";

let w: World;
beforeEach(async () => {
  w = await world();
}, 30000);

async function rejects(client: PoolClient, sql: string, params: unknown[] = []) {
  await client.query("savepoint s");
  try {
    await client.query(sql, params);
    await client.query("release savepoint s");
    return { rejected: false as const };
  } catch (error) {
    await client.query("rollback to savepoint s");
    const e = error as { code?: string; message: string };
    return { rejected: true as const, code: e.code, message: e.message };
  }
}

describe("A9 raw SQL integrity guards (final 0012 schema)", () => {
  it("enforces board task origin, one-way publication and immutable publication metadata", async () => {
    await publishBoardTask(w.adm, await preview(w.RV));
    const pool = rawPool();
    const c = await pool.connect();
    const results: Record<string, unknown> = {};
    try {
      await c.query("begin");
      const ins = (cols: string, vals: string) =>
        `insert into project_task(team_id,title,created_by,${cols}) values ('${w.dev}','raw','${w.adm}',${vals})`;
      results.insertPublishedBoardTask = await rejects(
        c,
        ins(
          "meeting_id,board_visibility,published_at,published_by",
          `'${w.M1}','published',now(),'${w.adm}'`,
        ),
      );
      results.insertOrdinaryWithPublishedAt = await rejects(c, ins("published_at", "now()"));
      results.insertOrdinaryWithPublishedBy = await rejects(c, ins("published_by", `'${w.adm}'`));
      results.insertOrdinaryWithBoth = await rejects(
        c,
        ins("published_at,published_by", `now(),'${w.adm}'`),
      );
      results.insertRestrictedWithPublishedAt = await rejects(
        c,
        ins("meeting_id,board_visibility,published_at", `'${w.M1}','restricted',now()`),
      );
      results.insertRestrictedWithoutMeeting = await rejects(
        c,
        ins("board_visibility", "'restricted'"),
      );
      results.insertBoardOriginWithoutVisibility = await rejects(c, ins("meeting_id", `'${w.M1}'`));
      results.insertVerticalOriginWithVisibility = await rejects(
        c,
        ins("meeting_id,board_visibility", `'${w.VMT}','restricted'`),
      );
      results.publishedToRestricted = await rejects(
        c,
        "update project_task set board_visibility='restricted', published_at=null, published_by=null where id=$1",
        [w.RV],
      );
      results.publishedToNull = await rejects(
        c,
        "update project_task set board_visibility=null, published_at=null, published_by=null where id=$1",
        [w.RV],
      );
      results.rewritePublishedAt = await rejects(
        c,
        "update project_task set published_at = published_at - interval '1 day' where id=$1",
        [w.RV],
      );
      results.rewritePublishedBy = await rejects(
        c,
        "update project_task set published_by=$2 where id=$1",
        [w.RV, w.ldr],
      );
      results.reassignBoardProvenance = await rejects(
        c,
        "update project_task set meeting_id=$2 where id=$1",
        [w.R, w.M2],
      );
      results.clearBoardProvenance = await rejects(
        c,
        "update project_task set meeting_id=null where id=$1",
        [w.R],
      );
      results.restrictedToNull = await rejects(
        c,
        "update project_task set board_visibility=null where id=$1",
        [w.R],
      );
      results.ordinaryAcquiresBoardOrigin = await rejects(
        c,
        "update project_task set meeting_id=$2 where id=$1",
        [w.O, w.M1],
      );
      results.ordinaryAcquiresVisibility = await rejects(
        c,
        "update project_task set meeting_id=$2, board_visibility='restricted' where id=$1",
        [w.O, w.M1],
      );
      results.ordinaryAcquiresPublishedMetadata = await rejects(
        c,
        "update project_task set published_at=now(), published_by=$2 where id=$1",
        [w.O, w.adm],
      );
      results.restrictedAcquiresPublishedMetadataOnly = await rejects(
        c,
        "update project_task set published_at=now(), published_by=$2 where id=$1",
        [w.R, w.adm],
      );
      results.publishWithoutMetadata = await rejects(
        c,
        "update project_task set board_visibility='published' where id=$1",
        [w.R],
      );
      // Positive control: the legitimate transition is still accepted by the database.
      results.legitimatePublish = await rejects(
        c,
        "update project_task set board_visibility='published', published_at=now(), published_by=$2 where id=$1",
        [w.R, w.ldr],
      );
      await c.query("rollback");
    } finally {
      c.release();
      await pool.end();
    }
    const expectRejected = Object.entries(results).filter(([k]) => k !== "legitimatePublish");
    for (const [name, r] of expectRejected)
      expect({ name, rejected: (r as { rejected: boolean }).rejected }).toEqual({
        name,
        rejected: true,
      });
    expect(results.legitimatePublish).toEqual({ rejected: false });
    for (const [name, r] of expectRejected)
      expect({ name, code: (r as { code?: string }).code }).toEqual({ name, code: "23514" });
  }, 30000);

  it("enforces meeting scope, decision lineage, review eligibility and milestone eligibility", async () => {
    const D2 = await saveDecision(w.ldr, {
      meetingId: w.M2,
      title: "Acc successor",
      rationale: "x",
      supersedesDecisionId: w.D1,
    });
    const pool = rawPool();
    const c = await pool.connect();
    const results: Record<string, { rejected: boolean; code?: string }> = {};
    try {
      await c.query("begin");
      results.boardToVertical = await rejects(
        c,
        "update workspace_meeting set kind='vertical', team_id=$2, status=null where id=$1",
        [w.M1, w.dev],
      );
      results.verticalToBoard = await rejects(
        c,
        "update workspace_meeting set kind='board', team_id=null, status='held' where id=$1",
        [w.VMT],
      );
      results.verticalTeamMove = await rejects(
        c,
        "update workspace_meeting set team_id=$2 where id=$1",
        [w.VMT, w.dev],
      );
      results.boardWithTeam = await rejects(
        c,
        `insert into workspace_meeting(kind,team_id,title,held_at,created_by,status) values ('board','${w.dev}','x',now(),'${w.adm}','held')`,
      );
      results.verticalWithoutTeam = await rejects(
        c,
        `insert into workspace_meeting(kind,title,held_at,created_by) values ('vertical','x',now(),'${w.adm}')`,
      );
      results.javascriptMinutes = await rejects(
        c,
        "update workspace_meeting set minutes_url='javascript:alert(1)' where id=$1",
        [w.M1],
      );
      results.decisionOriginMove = await rejects(
        c,
        "update workspace_decision set meeting_id=$2 where id=$1",
        [w.D1, w.M2],
      );
      results.decisionLineageRewrite = await rejects(
        c,
        "update workspace_decision set supersedes_decision_id=null where id=$1",
        [D2],
      );
      results.decisionSelfSupersede = await rejects(
        c,
        `insert into workspace_decision(id,meeting_id,title,created_by,supersedes_decision_id) values ('${randomUUID()}','${w.M2}','x','${w.adm}',null)`,
      ).then(async () =>
        rejects(c, "update workspace_decision set supersedes_decision_id=id where id=$1", [w.D1]),
      );
      results.decisionDoubleSupersede = await rejects(
        c,
        `insert into workspace_decision(meeting_id,title,created_by,supersedes_decision_id) values ('${w.M2}','x','${w.adm}','${w.D1}')`,
      );
      const verticalDecision = (
        await c.query(
          `insert into workspace_decision(meeting_id,title,created_by) values ('${w.VMT}','v','${w.adm}') returning id`,
        )
      ).rows[0].id;
      results.decisionCrossScope = await rejects(
        c,
        `insert into workspace_decision(meeting_id,title,created_by,supersedes_decision_id) values ('${w.M2}','x','${w.adm}','${verticalDecision}')`,
      );
      results.reviewOnOrigin = await rejects(
        c,
        `insert into meeting_task_review(meeting_id,task_id,status_at_review,reviewed_by) values ('${w.M1}','${w.R}','todo','${w.adm}')`,
      );
      results.reviewOnVertical = await rejects(
        c,
        `insert into meeting_task_review(meeting_id,task_id,status_at_review,reviewed_by) values ('${w.VMT}','${w.R}','todo','${w.adm}')`,
      );
      const past = (
        await c.query(
          `insert into workspace_meeting(kind,title,held_at,created_by,status) values ('board','past','2025-06-01','${w.adm}','held') returning id`,
        )
      ).rows[0].id;
      results.reviewBeforeOrigin = await rejects(
        c,
        `insert into meeting_task_review(meeting_id,task_id,status_at_review,reviewed_by) values ('${past}','${w.R}','todo','${w.adm}')`,
      );
      results.reviewOrdinaryNoEvidence = await rejects(
        c,
        `insert into meeting_task_review(meeting_id,task_id,status_at_review,reviewed_by) values ('${w.M2}','${w.O}','todo','${w.adm}')`,
      );
      results.milestoneRestrictedInsert = await rejects(
        c,
        `insert into project_milestone_task(project_id,milestone_id,task_id,created_by) values ('${w.P}','${w.MS}','${w.R}','${w.adm}')`,
      );
      await c.query(
        `insert into project_milestone_task(project_id,milestone_id,task_id,created_by) values ('${w.P}','${w.MS}','${w.O}','${w.adm}')`,
      );
      results.milestoneRestrictedUpdate = await rejects(
        c,
        "update project_milestone_task set task_id=$1 where task_id=$2",
        [w.R, w.O],
      );
      results.milestoneCrossProject = await rejects(
        c,
        `insert into project_milestone_task(project_id,milestone_id,task_id,created_by) values ('${w.Q}','${w.MS}','${w.O}','${w.adm}')`,
      );
      // Positive control: a legitimate review is accepted.
      results.legitimateReview = await rejects(
        c,
        `insert into meeting_task_review(meeting_id,task_id,status_at_review,reviewed_by) values ('${w.M2}','${w.R}','todo','${w.adm}')`,
      );
      await c.query("rollback");
    } finally {
      c.release();
      await pool.end();
    }
    for (const [name, r] of Object.entries(results)) {
      if (name === "legitimateReview") expect(r).toEqual({ rejected: false });
      else expect({ name, rejected: r.rejected }).toEqual({ name, rejected: true });
    }
    // Same-day board meetings: the review trigger uses strict held_at ordering.
    expect(DATES.m1 < DATES.m2).toBe(true);
  }, 30000);
});
