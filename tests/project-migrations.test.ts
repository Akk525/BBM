import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { Pool } from "pg";
// Slice 04 adds nullable project_task board columns; compare every pre-existing column exactly.
import { describe, expect, it } from "vitest";

const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")) as {
  entries: { tag: string }[];
};
async function replay(upgrade: boolean) {
  // Same guarded disposable database; a unique isolated schema, never application data.
  const pool = new Pool({
    connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
  });
  const client = await pool.connect();
  const schema = `slice01_replay_${randomBytes(6).toString("hex")}`;
  if (!/^slice01_replay_[0-9a-f]+$/.test(schema)) throw Error("Unsafe cleanup schema");
  try {
    const marker = await client.query(
      "select purpose from bum_test_safety.marker where purpose=$1",
      ["BUM disposable tests only"],
    );
    if (marker.rowCount !== 1) throw Error("Missing test marker");
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    let before: unknown;
    for (const [index, entry] of journal.entries.entries()) {
      if (upgrade && index === 9) {
        await client.query(
          "insert into person(id,kind) values ('71000000-0000-4000-8000-000000000001','member')",
        );
        await client.query(
          "insert into member(person_id,display_name,org_permission) values ('71000000-0000-4000-8000-000000000001','Historical actor','administrator')",
        );
        await client.query(
          "insert into project(id,team_id,name,type,created_at,updated_at) select '71000000-0000-4000-8000-000000000002',id,'Populated project','research','2025-01-01','2025-02-01' from team where slug='research'",
        );
        await client.query(
          "insert into project(id,name,type) values ('71000000-0000-4000-8000-000000000003','Legacy null lead','development')",
        );
        await client.query(
          "insert into project_task(team_id,project_id,title,created_by,created_at,updated_at,status) select team_id,id,'Existing task','71000000-0000-4000-8000-000000000001','2025-01-03','2025-02-04','blocked' from project where name='Populated project'",
        );
        before = (
          await client.query(
            "select * from (select (to_jsonb(t) - array['board_visibility','published_at','published_by']) as row from project_task t union all select to_jsonb(p) from project p) records order by row::text",
          )
        ).rows;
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
    if (upgrade) {
      const after = (
        await client.query(
          "select * from (select (to_jsonb(t) - array['board_visibility','published_at','published_by']) as row from project_task t union all select to_jsonb(p) from project p) records order by row::text",
        )
      ).rows;
      expect(after).toEqual(before);
      expect((await client.query("select created_by from project_team")).rows).toEqual([
        { created_by: null },
      ]);
      expect(
        (
          await client.query(
            "select count(*)::int as n from project_team pt join project p on p.id=pt.project_id where p.team_id=pt.team_id",
          )
        ).rows[0]?.n,
      ).toBe(1);
    }
    // Legacy writer can create and change a lead without knowing about project_team.
    await client.query(
      "insert into project(id,team_id,name,type) select '71000000-0000-4000-8000-000000000004',id,'Old writer','education' from team where slug='education'",
    );
    await client.query(
      "update project set team_id=(select id from team where slug='development') where name='Old writer'",
    );
    expect(
      (
        await client.query(
          "select count(*)::int as n from project_team where project_id='71000000-0000-4000-8000-000000000004'",
        )
      ).rows[0]?.n,
    ).toBe(2);
    await expect(
      client.query(
        "delete from project_team where project_id='71000000-0000-4000-8000-000000000004' and team_id=(select id from team where slug='development')",
      ),
    ).rejects.toMatchObject({ code: "23503" });
  } finally {
    await client.query("ROLLBACK");
    await client.query("SET search_path TO public");
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    client.release();
    await pool.end();
  }
}
describe("Slice 01 migration replay", () => {
  it(
    "replays every migration on a fresh schema and keeps legacy writers compatible",
    async () => replay(false),
    15000,
  );
  it(
    "upgrades representative populated data without changing IDs or historical timestamps",
    async () => replay(true),
    15000,
  );
});
