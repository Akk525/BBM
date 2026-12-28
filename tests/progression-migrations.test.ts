import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { Pool, type PoolClient } from "pg";
import { describe, expect, it } from "vitest";

const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")) as {
  entries: { tag: string }[];
};
const slice05 = journal.entries.findIndex((entry) => entry.tag === "0013_member_progression");
const historyTables = [
  "member_lifecycle_transition",
  "member_profile",
  "position",
  "position_appointment",
  "project_membership_period",
  "project_role_period",
  "team_membership_period",
  "team_role_period",
];

async function snapshotTables(client: PoolClient, schema: string) {
  const tables = (
    await client.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema=$1 and table_type='BASE TABLE' order by table_name",
      [schema],
    )
  ).rows.map((row) => row.table_name);
  const rows: Record<string, string[]> = {};
  for (const table of tables)
    rows[table] = (
      await client.query<{ row: string }>(
        `select to_jsonb(t)::text as row from "${schema}"."${table}" t order by 1`,
      )
    ).rows.map((row) => row.row);
  return rows;
}

async function replay(populated: boolean) {
  const pool = new Pool({
    connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
  });
  const client = await pool.connect();
  const schema = `slice05_replay_${randomBytes(6).toString("hex")}`;
  if (!/^slice05_replay_[0-9a-f]+$/.test(schema)) throw Error("Unsafe schema");
  try {
    const marker = await client.query(
      "select purpose from bum_test_safety.marker where purpose=$1",
      ["BUM disposable tests only"],
    );
    if (marker.rowCount !== 1) throw Error("Missing disposable marker");
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    expect(slice05).toBe(13);
    let before: Record<string, string[]> = {};
    for (const [index, entry] of journal.entries.entries()) {
      if (populated && index === slice05) {
        await client.query(`
          insert into person(id,kind) values
            ('75000000-0000-4000-8000-000000000001','member'),
            ('75000000-0000-4000-8000-000000000002','member');
          insert into member(person_id,display_name,org_permission) values
            ('75000000-0000-4000-8000-000000000001','Historical lead','leadership'),
            ('75000000-0000-4000-8000-000000000002','Historical member','member');
          -- 02:30Z on Sep 3 is still Sep 2 in Indianapolis: the backfill must use the local date.
          insert into team_membership(team_id,member_id,role,joined_at)
            select id,'75000000-0000-4000-8000-000000000001','lead','2024-09-03T02:30:00Z' from team where slug='research';
          insert into team_membership(team_id,member_id,role,joined_at)
            select id,'75000000-0000-4000-8000-000000000002','member','2025-01-15T18:00:00Z' from team where slug='research';
          insert into project(id,team_id,name,type,created_at,updated_at)
            select '75000000-0000-4000-8000-000000000003',id,'Historical project','research','2025-01-01','2025-02-01' from team where slug='research';
          insert into project_membership(project_id,member_id,role,joined_at) values
            ('75000000-0000-4000-8000-000000000003','75000000-0000-4000-8000-000000000001','lead','2025-01-02T12:00:00Z'),
            ('75000000-0000-4000-8000-000000000003','75000000-0000-4000-8000-000000000002','viewer','2025-03-04T12:00:00Z');
          insert into activity(actor_id,subject_type,subject_id,verb) values
            ('75000000-0000-4000-8000-000000000001','project','75000000-0000-4000-8000-000000000003','created');
        `);
        before = await snapshotTables(client, schema);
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
    const after = await snapshotTables(client, schema);
    for (const table of historyTables) expect(after[table], table).toBeDefined();
    expect(
      (
        await client.query(
          "select extnamespace::regnamespace::text as ns from pg_extension where extname='btree_gist'",
        )
      ).rows,
    ).toEqual([{ ns: "public" }]);
    const exclusions = await client.query<{ conname: string; def: string }>(
      "select conname, pg_get_constraintdef(oid) as def from pg_constraint where contype='x' and connamespace=$1::regnamespace order by conname",
      [schema],
    );
    expect(exclusions.rows.map((row) => row.conname)).toEqual([
      "position_appointment_no_definite_overlap",
      "project_membership_period_no_definite_overlap",
      "project_role_period_no_definite_overlap",
      "team_membership_period_no_definite_overlap",
      "team_role_period_no_definite_overlap",
    ]);
    for (const row of exclusions.rows) expect(row.def).toContain("certain_span WITH &&");
    if (!populated) {
      for (const table of historyTables) expect(after[table], table).toEqual([]);
      return;
    }
    // Every pre-existing row in every pre-existing table is unchanged.
    for (const [table, rows] of Object.entries(before)) expect(after[table], table).toEqual(rows);
    const teamPeriods = await client.query(
      `select m.display_name, p.start_precision, p.start_date::text, p.end_state, p.source, p.recorded_by,
         r.role, r.start_precision as role_start, r.source as role_source, r.end_state as role_end
       from team_membership_period p join member m on m.person_id=p.member_id
       join team_role_period r on r.membership_period_id=p.id order by m.display_name`,
    );
    expect(teamPeriods.rows).toEqual([
      {
        display_name: "Historical lead",
        start_precision: "day",
        start_date: "2024-09-02",
        end_state: "ongoing",
        source: "migration",
        recorded_by: null,
        role: "lead",
        role_start: "unknown",
        role_source: "migration",
        role_end: "ongoing",
      },
      {
        display_name: "Historical member",
        start_precision: "day",
        start_date: "2025-01-15",
        end_state: "ongoing",
        source: "migration",
        recorded_by: null,
        role: "member",
        role_start: "unknown",
        role_source: "migration",
        role_end: "ongoing",
      },
    ]);
    const projectPeriods = await client.query(
      `select p.start_date::text, r.role, r.start_precision, p.source
       from project_membership_period p join project_role_period r on r.membership_period_id=p.id order by p.start_date`,
    );
    expect(projectPeriods.rows).toEqual([
      { start_date: "2025-01-02", role: "lead", start_precision: "unknown", source: "migration" },
      { start_date: "2025-03-04", role: "viewer", start_precision: "unknown", source: "migration" },
    ]);
    // Nothing is inferred: no lifecycle, appointments, positions or profiles.
    for (const table of [
      "member_lifecycle_transition",
      "member_profile",
      "position",
      "position_appointment",
    ])
      expect(after[table], table).toEqual([]);
    // The ongoing role core starts nowhere: unknown start yields a NULL core, never unbounded.
    expect(
      (
        await client.query(
          "select count(*)::int as n from team_role_period where certain_span is null",
        )
      ).rows,
    ).toEqual([{ n: 2 }]);
  } finally {
    await client.query("ROLLBACK");
    await client.query("SET search_path TO public");
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    client.release();
    await pool.end();
  }
}

describe("Slice 05 migration 0013", () => {
  it("replays every migration on a fresh disposable schema", async () => replay(false), 30000);
  it(
    "upgrades populated memberships with an honest backfill and unchanged rows",
    async () => replay(true),
    30000,
  );

  it("appends 0013 to accepted history and links its snapshot to 0012", () => {
    const snapshot = (id: string) =>
      JSON.parse(readFileSync(`db/migrations/meta/${id}_snapshot.json`, "utf8"));
    expect(snapshot("0013").prevId).toBe(snapshot("0012").id);
    expect(snapshot("0014").prevId).toBe(snapshot("0013").id);
    expect(journal.entries.map((entry) => entry.tag).slice(12)).toEqual([
      "0012_slice04_board_meetings",
      "0013_member_progression",
      "0014_deal_next_step_and_main_contact",
    ]);
    const hash = (file: string) =>
      createHash("sha256")
        .update(readFileSync(`db/migrations/${file}`))
        .digest("hex");
    // The accepted 0012 bytes are unchanged by this slice.
    expect(hash("0012_slice04_board_meetings.sql")).toBe(
      "4e122252a4153ceb12e917a1aa26cb5654871b675cee2f1c2edd94a8d907b076",
    );
  });
});
