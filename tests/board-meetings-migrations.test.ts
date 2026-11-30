import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";

const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")) as {
  entries: { tag: string }[];
};
const slice04 = journal.entries.findIndex((entry) => entry.tag === "0012_slice04_board_meetings");
const executionRows = `select row_to_json(m)::text as row from project_milestone m
  union all select row_to_json(l)::text from project_milestone_task l
  union all select row_to_json(u)::text from project_update u
  union all select row_to_json(o)::text from project_outcome o order by row`;
// Pre-existing columns only, so populated rows can be compared exactly across the upgrade.
const legacy = `select * from (
  select (to_jsonb(m) - array['kind','agenda','status','minutes_url','minutes_section_url'])::text as row from workspace_meeting m
  union all select (to_jsonb(d) - array['description','decided_on','team_id','project_id','supersedes_decision_id'])::text from workspace_decision d
  union all select (to_jsonb(t) - array['board_visibility','published_at','published_by'])::text from project_task t
  union all select to_jsonb(a)::text from activity a
) existing order by row`;

async function replay(populated: boolean) {
  const pool = new Pool({
    connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
  });
  const client = await pool.connect();
  const schema = `slice04_replay_${randomBytes(6).toString("hex")}`;
  if (!/^slice04_replay_[0-9a-f]+$/.test(schema)) throw Error("Unsafe schema");
  try {
    const marker = await client.query(
      "select purpose from bum_test_safety.marker where purpose=$1",
      ["BUM disposable tests only"],
    );
    if (marker.rowCount !== 1) throw Error("Missing disposable marker");
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    let before: unknown;
    let executionBefore: unknown;
    expect(slice04).toBe(12);
    for (const [index, entry] of journal.entries.entries()) {
      if (populated && index === slice04) {
        await client.query(`
          insert into person(id,kind) values ('74000000-0000-4000-8000-000000000001','member');
          insert into member(person_id,display_name,org_permission) values ('74000000-0000-4000-8000-000000000001','Historical actor','leadership');
          insert into project(id,team_id,name,type,created_at,updated_at) select '74000000-0000-4000-8000-000000000002',id,'Historical project','development','2025-01-01','2025-02-01' from team where slug='development';
          insert into workspace_meeting(id,team_id,title,held_at,notes,created_by,created_at,updated_at) select '74000000-0000-4000-8000-000000000003',id,'Historical vertical meeting','2025-03-01T15:00:00Z','Historical notes','74000000-0000-4000-8000-000000000001','2025-03-01','2025-03-02' from team where slug='development';
          insert into workspace_meeting(id,team_id,title,held_at,created_by,archived_at) select '74000000-0000-4000-8000-000000000004',id,'Archived meeting','2025-04-01T15:00:00Z','74000000-0000-4000-8000-000000000001','2025-05-01' from team where slug='research';
          insert into workspace_decision(id,meeting_id,title,rationale,created_by,created_at,updated_at) values ('74000000-0000-4000-8000-000000000005','74000000-0000-4000-8000-000000000003','Historical decision','Historical rationale','74000000-0000-4000-8000-000000000001','2025-03-01','2025-03-03');
          insert into project_task(id,team_id,project_id,meeting_id,title,created_by,status,created_at,updated_at) select '74000000-0000-4000-8000-000000000006',id,'74000000-0000-4000-8000-000000000002','74000000-0000-4000-8000-000000000003','Historical action item','74000000-0000-4000-8000-000000000001','blocked','2025-03-01','2025-03-04' from team where slug='development';
          insert into activity(actor_id,subject_type,subject_id,verb) values ('74000000-0000-4000-8000-000000000001','task','74000000-0000-4000-8000-000000000006','created');
        `);
        await client.query(`
          insert into project_milestone(id,project_id,title,position,created_by,created_at,updated_at)
          values ('74000000-0000-4000-8000-000000000007','74000000-0000-4000-8000-000000000002','Checkpoint',0,'74000000-0000-4000-8000-000000000001','2025-01-01','2025-02-02');
          insert into project_milestone_task(project_id,milestone_id,task_id,created_by)
          values ('74000000-0000-4000-8000-000000000002','74000000-0000-4000-8000-000000000007','74000000-0000-4000-8000-000000000006','74000000-0000-4000-8000-000000000001');
          insert into project_update(project_id,author_id,summary,period_start,period_end)
          values ('74000000-0000-4000-8000-000000000002','74000000-0000-4000-8000-000000000001','Progress','2025-01-01','2025-01-09');
          insert into project_outcome(project_id,recorded_by,category,description,outcome_date)
          values ('74000000-0000-4000-8000-000000000002','74000000-0000-4000-8000-000000000001','deployment','Deployed','2025-01-09');
        `);
        executionBefore = (await client.query(executionRows)).rows;
        before = (await client.query(legacy)).rows;
      }
      await client.query("BEGIN");
      try {
        const sql = readFileSync(`db/migrations/${entry.tag}.sql`, "utf8").replaceAll(
          '"public".',
          `"${schema}".`,
        );
        for (const statement of sql.split("--> statement-breakpoint"))
          if (statement.trim()) await client.query(statement);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
    if (populated) {
      expect((await client.query(legacy)).rows).toEqual(before);
      expect((await client.query(executionRows)).rows).toEqual(executionBefore);
      // Backfill is by column defaults only: no invented board meetings, statuses, dates or links.
      expect(
        (
          await client.query(
            "select kind, agenda, status, minutes_url, minutes_section_url from workspace_meeting order by id",
          )
        ).rows,
      ).toEqual([
        {
          kind: "vertical",
          agenda: "",
          status: null,
          minutes_url: null,
          minutes_section_url: null,
        },
        {
          kind: "vertical",
          agenda: "",
          status: null,
          minutes_url: null,
          minutes_section_url: null,
        },
      ]);
      expect(
        (
          await client.query(
            "select description, decided_on, team_id, project_id, supersedes_decision_id from workspace_decision",
          )
        ).rows,
      ).toEqual([
        {
          description: "",
          decided_on: null,
          team_id: null,
          project_id: null,
          supersedes_decision_id: null,
        },
      ]);
      expect(
        (
          await client.query(
            "select board_visibility, published_at, published_by from project_task",
          )
        ).rows,
      ).toEqual([{ board_visibility: null, published_at: null, published_by: null }]);
      // Legacy-shaped writers still work after the upgrade.
      await client.query(
        "insert into workspace_meeting(team_id,title,held_at,created_by) select id,'Legacy writer','2026-01-01','74000000-0000-4000-8000-000000000001' from team where slug='education'",
      );
      await client.query(
        "update workspace_decision set title='Edited by legacy writer' where id='74000000-0000-4000-8000-000000000005'",
      );
    }
    for (const table of [
      "workspace_meeting_attendee",
      "workspace_meeting_team",
      "workspace_meeting_project",
      "meeting_task_review",
    ])
      expect((await client.query(`select * from ${table}`)).rows).toEqual([]);
    const triggers = await client.query(
      "select tgname, pg_get_triggerdef(t.oid) as trigger_def, pg_get_functiondef(t.tgfoid) as function_def from pg_trigger t join pg_class c on c.oid=t.tgrelid where c.relnamespace=$1::regnamespace and not tgisinternal order by tgname",
      [schema],
    );
    expect(triggers.rows.map((row) => row.tgname)).toEqual([
      "meeting_task_review_check",
      "project_lead_participation_sync",
      "project_milestone_task_visibility_check",
      "project_task_board_origin_check",
      "workspace_decision_lineage_check",
      "workspace_meeting_kind_guard",
    ]);
    const guards = new Map(triggers.rows.map((row) => [row.tgname, row]));
    for (const [name, functionText] of [
      ["meeting_task_review_check", "earlier origin or review"],
      ["project_milestone_task_visibility_check", "unavailable for milestone association"],
      ["project_task_board_origin_check", "Board publication metadata is immutable"],
      ["workspace_decision_lineage_check", "same confidentiality scope"],
      ["workspace_meeting_kind_guard", "Meeting confidentiality scope is immutable"],
    ] as const) {
      expect(guards.get(name)?.trigger_def).toContain("EXECUTE FUNCTION");
      expect(guards.get(name)?.function_def).toContain(functionText);
    }
    expect(
      (
        await client.query(
          "select condeferrable,condeferred from pg_constraint where conname='project_lead_participation_fk' and connamespace=$1::regnamespace",
          [schema],
        )
      ).rows,
    ).toEqual([{ condeferrable: true, condeferred: true }]);
  } finally {
    await client.query("ROLLBACK");
    await client.query("SET search_path TO public");
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    client.release();
    await pool.end();
  }
}

describe("Final board meetings migration replay", () => {
  it("replays every migration on a fresh disposable schema", async () => replay(false), 20000);
  it(
    "upgrades populated vertical meetings, decisions and meeting tasks without changing existing values",
    async () => replay(true),
    20000,
  );
});

it("keeps accepted migration history and links the 0012 snapshot to accepted 0011", () => {
  const snapshot = (id: string) =>
    JSON.parse(readFileSync(`db/migrations/meta/${id}_snapshot.json`, "utf8"));
  expect(snapshot("0011").id).toBe("05cf6604-6135-49d6-9cd4-4d3ec8b8b1aa");
  expect(snapshot("0012").prevId).toBe(snapshot("0011").id);
  expect(
    createHash("sha256")
      .update(readFileSync("db/migrations/0011_project_execution.sql"))
      .digest("hex"),
  ).toBe("1b23bc79d8d8771d43254e3a47a2fe27638be4c4335d5308a5429f0f189f7075");
  expect(Object.keys(snapshot("0012").tables)).toHaveLength(31);
});
