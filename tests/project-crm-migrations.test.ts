import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";
const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")) as {
  entries: { tag: string }[];
};
const records =
  "select * from (select row_to_json(p)::text as row from project p union all select row_to_json(t)::text from project_task t union all select row_to_json(pt)::text from project_team pt union all select row_to_json(pm)::text from project_membership pm union all select row_to_json(o)::text from organization o union all select row_to_json(op)::text from opportunity op union all select row_to_json(a)::text from activity a) existing order by row";
async function replay(populated: boolean) {
  const pool = new Pool({
    connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
  });
  const client = await pool.connect();
  const schema = `slice02_replay_${randomBytes(6).toString("hex")}`;
  if (!/^slice02_replay_[0-9a-f]+$/.test(schema)) throw Error("Unsafe schema");
  try {
    const marker = await client.query(
      "select purpose from bum_test_safety.marker where purpose=$1",
      ["BUM disposable tests only"],
    );
    if (marker.rowCount !== 1) throw Error("Missing disposable marker");
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    let before: unknown;
    for (const [index, entry] of journal.entries.entries()) {
      if (populated && index === 10) {
        await client.query(`
          insert into person(id,kind) values ('73000000-0000-4000-8000-000000000001','member');
          insert into member(person_id,display_name,org_permission) values ('73000000-0000-4000-8000-000000000001','Historical actor','administrator');
          insert into project(id,team_id,name,type,created_at,updated_at) select '73000000-0000-4000-8000-000000000002',id,'Cross-vertical fixture','research','2025-01-01','2025-02-01' from team where slug='research';
          insert into project(id,name,type) values ('73000000-0000-4000-8000-000000000003','Legacy nullable lead','development');
          insert into project_team(project_id,team_id,created_by) select '73000000-0000-4000-8000-000000000002',id,'73000000-0000-4000-8000-000000000001' from team where slug='development';
          insert into project_membership(project_id,member_id,role) values ('73000000-0000-4000-8000-000000000002','73000000-0000-4000-8000-000000000001','contributor');
          insert into project_task(team_id,project_id,title,created_by,assignee_id,status,created_at,updated_at) select id,'73000000-0000-4000-8000-000000000002','Persisted cross-vertical task','73000000-0000-4000-8000-000000000001','73000000-0000-4000-8000-000000000001','blocked','2025-01-03','2025-02-04' from team where slug='development';
          insert into organization(id,name,relationship_owner_id) values ('73000000-0000-4000-8000-000000000004','Existing CRM organization','73000000-0000-4000-8000-000000000001');
          insert into opportunity(id,organization_id,title,kind,stage,notes,owner_id,next_follow_up,created_at) values ('73000000-0000-4000-8000-000000000005','73000000-0000-4000-8000-000000000004','Existing negotiation','collaboration','negotiating','Preserved notes','73000000-0000-4000-8000-000000000001','2026-12-05','2025-01-04');
          insert into activity(actor_id,subject_type,subject_id,verb) values ('73000000-0000-4000-8000-000000000001','project','73000000-0000-4000-8000-000000000002','created');
        `);
        before = (await client.query(records)).rows;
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
    if (populated) expect((await client.query(records)).rows).toEqual(before);
    expect((await client.query("select * from project_organization")).rows).toEqual([]);
    expect((await client.query("select * from project_opportunity")).rows).toEqual([]);
    expect(
      (
        await client.query(
          "select condeferrable,condeferred from pg_constraint where conname='project_lead_participation_fk' and connamespace=$1::regnamespace",
          [schema],
        )
      ).rows,
    ).toEqual([{ condeferrable: true, condeferred: true }]);
    expect(
      (
        await client.query(
          "select count(*)::int as n from pg_trigger where tgname='project_lead_participation_sync' and tgrelid=$1::regclass",
          [`${schema}.project`],
        )
      ).rows[0]?.n,
    ).toBe(1);
  } finally {
    await client.query("ROLLBACK");
    await client.query("SET search_path TO public");
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    client.release();
    await pool.end();
  }
}
describe("Slice 02 migration replay", () => {
  it("replays every migration on a fresh disposable schema", async () => replay(false), 15000);
  it(
    "upgrades populated Slice 01/CRM records byte-for-byte and retains trigger/deferred constraints",
    async () => replay(true),
    15000,
  );
});
