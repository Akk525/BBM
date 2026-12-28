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

/** Migration 0014 adds two optional columns. Everything older must still match exactly. */
const without0014 = (rows: { row: string }[]) => rows.map(({ row }) => ({ row: row.replace('"main_contact_id": null, ', "").replace('"next_step": "", ', "") }));

describe("Independent Slice 05 populated upgrade", () => {
  it("preserves all existing columns and honestly backfills 0012 to 0013", async () => {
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
      let exact: Record<string, unknown[]> = {};
      const allRows = async (t: string) => (await client.query(`select to_jsonb(x)::text as row from "${schema}"."${t}" x order by 1`)).rows;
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
        if (index === 13) {
          await client.query(`
            update member set archived_at='2025-11-05T18:13:17Z' where person_id='${id(2)}';
            insert into team_membership(team_id,member_id,role,joined_at) select id,'${id(2)}','member','2024-09-03T02:30:00Z' from team where slug='research';
            update team_membership set role='lead' where member_id='${id(2)}';
            update project_membership set role='viewer',joined_at='2025-01-07T18:13:17Z' where member_id='${id(2)}';
            insert into project_team(project_id,team_id,created_by,created_at) select '${id(10)}',id,'${id(1)}','2025-02-05T18:13:17Z' from team where slug='research';
            insert into organization(id,name,created_at) values ('${id(80)}','Review partner','2025-01-05T18:13:17Z');
            insert into project_organization(project_id,organization_id,relationship_type,created_by,updated_by,created_at,updated_at)
              values ('${id(10)}','${id(80)}','partner','${id(1)}','${id(1)}','2025-01-05T18:13:17Z','2025-01-06T18:13:17Z');
          `);
          tablesAt0012 = await tables();
          exact = Object.fromEntries(await Promise.all(tablesAt0012.map(async t => [t,await allRows(t)])));
        }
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
      for(const [t,before] of Object.entries(exact)) expect(without0014(await allRows(t)),t).toEqual(before);
      const team = await client.query("select p.start_date::text, r.role, r.start_precision from team_membership_period p join team_role_period r on r.membership_period_id=p.id");
      expect(team.rows).toEqual([{start_date:"2024-09-02",role:"lead",start_precision:"unknown"}]);
      const proj = await client.query("select p.start_date::text, r.role, r.start_precision from project_membership_period p join project_role_period r on r.membership_period_id=p.id");
      expect(proj.rows).toEqual([{start_date:"2025-01-07",role:"viewer",start_precision:"unknown"}]);
      for(const t of ["position","position_appointment","member_profile","member_lifecycle_transition"]) expect(await allRows(t)).toEqual([]);
      expect((await tables()).length - tablesAt0012.length).toBe(8);
    } finally {
      await client.query("rollback").catch(() => {});
      await client.query("set search_path to public");
      await client.query(`drop schema if exists "${schema}" cascade`);
      client.release();
      await pool.end();
    }
  }, 60000);
});
