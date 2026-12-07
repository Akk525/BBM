// Adapted from Claude’s independent Cycle 01 acceptance suite (reviewed 3644cf4).
// Independent acceptance: populated upgrades 0010 -> 0011 -> 0012 on a disposable schema, compared row by row
// across every pre-existing table, plus direct PostgreSQL catalog inspection of the final schema.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";

const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")) as {
  entries: { tag: string }[];
};
const NEW_COLUMNS: Record<string, string[]> = {
  workspace_meeting: ["kind", "agenda", "status", "minutes_url", "minutes_section_url"],
  workspace_decision: [
    "description",
    "decided_on",
    "team_id",
    "project_id",
    "supersedes_decision_id",
  ],
  project_task: ["board_visibility", "published_at", "published_by"],
};
const id = (n: number) => `75000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function snapshotTables(client: import("pg").PoolClient, schema: string, tables: string[]) {
  const out: Record<string, string[]> = {};
  for (const t of tables) {
    const drop = NEW_COLUMNS[t] ? ` - array[${NEW_COLUMNS[t].map((c) => `'${c}'`).join(",")}]` : "";
    const { rows } = await client.query(
      `select (to_jsonb(x)${drop})::text as r from "${schema}"."${t}" x order by 1`,
    );
    out[t] = rows.map((r) => r.r);
  }
  return out;
}

describe("A17 independent populated upgrade and final schema", () => {
  it("upgrades populated 0010 and 0011 data through 0012 without changing any existing value", async () => {
    const pool = new Pool({
      connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
    });
    const client = await pool.connect();
    const schema = `acc_replay_${randomBytes(6).toString("hex")}`;
    if (!/^acc_replay_[0-9a-f]{12}$/.test(schema)) throw Error("unsafe schema");
    try {
      const marker = await client.query(
        "select purpose from bum_test_safety.marker where purpose='BUM disposable tests only'",
      );
      expect(marker.rowCount).toBe(1);
      await client.query(`create schema "${schema}"`);
      await client.query(`set search_path to "${schema}", public`);
      let before0011: Record<string, string[]> = {};
      let before0012: Record<string, string[]> = {};
      let tablesAt0010: string[] = [];
      let tablesAt0011: string[] = [];
      // Slice 05: the accepted 0012 schema is measured where it ends, before 0013 is applied.
      let tablesAt0012: string[] = [];
      const tables = async () =>
        (
          await client.query("select tablename from pg_tables where schemaname=$1 order by 1", [
            schema,
          ])
        ).rows.map((r) => r.tablename as string);
      for (const [index, entry] of journal.entries.entries()) {
        if (index === 11) {
          await client.query(`
            insert into person(id,kind) values ('${id(1)}','member'),('${id(2)}','member');
            insert into member(person_id,display_name,org_permission) values ('${id(1)}','Hist admin','administrator'),('${id(2)}','Hist member','member');
            insert into project(id,team_id,name,type,created_at,updated_at) select '${id(10)}',id,'Hist project','development','2025-01-01','2025-02-01' from team where slug='development';
            insert into project_membership(project_id,member_id,role) values ('${id(10)}','${id(2)}','contributor');
            insert into workspace_meeting(id,team_id,title,held_at,notes,created_by,created_at,updated_at) select '${id(20)}',id,'Hist vertical meeting','2025-03-01T15:00:00Z','hist notes','${id(1)}','2025-03-01','2025-03-02' from team where slug='development';
            insert into workspace_decision(id,meeting_id,title,rationale,created_by,created_at,updated_at) values ('${id(30)}','${id(20)}','Hist decision','hist rationale','${id(1)}','2025-03-01','2025-03-03');
            insert into project_task(id,team_id,project_id,meeting_id,title,created_by,assignee_id,status,created_at,updated_at) select '${id(40)}',id,'${id(10)}','${id(20)}','Hist meeting task','${id(1)}','${id(2)}','blocked','2025-03-01','2025-03-04' from team where slug='development';
            insert into project_task(id,team_id,title,created_by,created_at,archived_at) select '${id(41)}',id,'Hist archived team task','${id(1)}','2025-01-06','2025-02-06' from team where slug='development';
            insert into activity(actor_id,subject_type,subject_id,verb) values ('${id(1)}','task','${id(40)}','created');
          `);
          tablesAt0010 = await tables();
          before0011 = await snapshotTables(
            client,
            schema,
            tablesAt0010.filter((t) => t !== "__drizzle_migrations"),
          );
        }
        if (index === 13) tablesAt0012 = await tables();
        if (index === 12) {
          // Accepted 0011 is now applied: compare, then add Slice 03 execution rows.
          expect(await snapshotTables(client, schema, Object.keys(before0011))).toEqual(before0011);
          await client.query(`
            insert into project_milestone(id,project_id,title,position,created_by,created_at,updated_at) values ('${id(50)}','${id(10)}','Hist milestone',0,'${id(1)}','2025-04-01','2025-04-02');
            insert into project_milestone_task(project_id,milestone_id,task_id,created_by,created_at) values ('${id(10)}','${id(50)}','${id(40)}','${id(1)}','2025-04-03');
            insert into project_update(id,project_id,author_id,summary,reported_at,created_at,updated_at) values ('${id(60)}','${id(10)}','${id(2)}','Hist update','2025-04-05','2025-04-05','2025-04-05');
            insert into project_outcome(id,project_id,category,description,outcome_date,recorded_by,evidence_url,created_at,updated_at) values ('${id(70)}','${id(10)}','prototype_completed','Hist outcome','2025-04-06','${id(1)}','https://example.com/hist','2025-04-06','2025-04-06');
          `);
          tablesAt0011 = await tables();
          before0012 = await snapshotTables(
            client,
            schema,
            tablesAt0011.filter((t) => t !== "__drizzle_migrations"),
          );
        }
        await client.query("begin");
        try {
          const sql = readFileSync(`db/migrations/${entry.tag}.sql`, "utf8").replaceAll(
            '"public".',
            `"${schema}".`,
          );
          for (const statement of sql.split("--> statement-breakpoint"))
            if (statement.trim()) await client.query(statement);
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      }
      // Every pre-existing table and value is unchanged after 0012 (new columns excluded and checked below).
      expect(await snapshotTables(client, schema, Object.keys(before0012))).toEqual(before0012);
      const defaults = await client.query(`
        select (select json_agg(json_build_object('kind',kind,'agenda',agenda,'status',status,'minutes',minutes_url)) from workspace_meeting) m,
               (select json_agg(json_build_object('desc',description,'decided',decided_on,'team',team_id,'project',project_id,'sup',supersedes_decision_id)) from workspace_decision) d,
               (select json_agg(json_build_object('vis',board_visibility,'at',published_at,'by',published_by)) from project_task) t`);
      expect(defaults.rows[0].m).toEqual([
        { kind: "vertical", agenda: "", status: null, minutes: null },
      ]);
      expect(defaults.rows[0].d).toEqual([
        { desc: "", decided: null, team: null, project: null, sup: null },
      ]);
      expect(defaults.rows[0].t).toEqual([
        { vis: null, at: null, by: null },
        { vis: null, at: null, by: null },
      ]);
      // Legacy-shaped writers.
      await client.query(
        `insert into workspace_meeting(team_id,title,held_at,created_by) select id,'Legacy writer','2026-01-01','${id(1)}' from team where slug='research'`,
      );
      await client.query(`update workspace_decision set title='Legacy edit' where id='${id(30)}'`);
      await client.query(
        `insert into project_task(team_id,project_id,title,created_by) select id,'${id(10)}','Legacy task','${id(1)}' from team where slug='development'`,
      );
      await client.query(`update project_task set status='done' where id='${id(40)}'`);
      // Final schema read directly from the catalog.
      const triggers = (
        await client.query(
          "select t.tgname, c.relname, pg_get_triggerdef(t.oid) def from pg_trigger t join pg_class c on c.oid=t.tgrelid where c.relnamespace=$1::regnamespace and not t.tgisinternal order by 1",
          [schema],
        )
      ).rows;
      expect(triggers.map((t) => t.tgname)).toEqual([
        "meeting_task_review_check",
        "project_lead_participation_sync",
        "project_milestone_task_visibility_check",
        "project_task_board_origin_check",
        "workspace_decision_lineage_check",
        "workspace_meeting_kind_guard",
      ]);
      const fns = (
        await client.query(
          "select proname from pg_proc where pronamespace=$1::regnamespace order by 1",
          [schema],
        )
      ).rows.map((r) => r.proname);
      const deferred = await client.query(
        "select condeferrable,condeferred from pg_constraint where conname='project_lead_participation_fk' and connamespace=$1::regnamespace",
        [schema],
      );
      expect(deferred.rows).toEqual([{ condeferrable: true, condeferred: true }]);
      const checks = (
        await client.query(
          "select conname, pg_get_constraintdef(oid) def from pg_constraint where connamespace=$1::regnamespace and conname in ('task_board_publication_consistent','task_board_visibility_origin','workspace_meeting_kind_scope','workspace_decision_supersedes_unique','project_task_project_id_key','project_milestone_task_task_fk','project_milestone_task_milestone_fk') order by 1",
          [schema],
        )
      ).rows;
      expect(checks.map((c) => c.conname)).toEqual([
        "project_milestone_task_milestone_fk",
        "project_milestone_task_task_fk",
        "project_task_project_id_key",
        "task_board_publication_consistent",
        "task_board_visibility_origin",
        "workspace_decision_supersedes_unique",
        "workspace_meeting_kind_scope",
      ]);
      expect(checks.find((c) => c.conname === "task_board_publication_consistent")?.def).toMatch(
        /NOT \(board_visibility IS DISTINCT FROM 'published'.*\(board_visibility IS DISTINCT FROM 'published'/s,
      );
      const hashes = (
        await client.query("select count(*)::int n from pg_tables where schemaname=$1", [schema])
      ).rows[0].n;
      expect(tablesAt0012.length).toBe(31);
      // 0013 (Slice 05) adds exactly the eight history tables and nothing else.
      expect(hashes).toBe(31 + 8);
    } finally {
      await client.query("rollback").catch(() => {});
      await client.query("set search_path to public");
      await client.query(`drop schema if exists "${schema}" cascade`);
      client.release();
      await pool.end();
    }
  }, 60000);
});
