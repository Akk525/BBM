import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { verifyWorktreeDatabase } from "../lib/testing/worktree-database";
import { getWorktreeProfile, requireWorktreeDatabaseUrl } from "../lib/testing/worktree-profile";

const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")) as {
  entries: { tag: string }[];
};
const latest = journal.entries.at(-1);
if (!latest) throw new Error("Migration journal empty");
const snapshot = JSON.parse(
  readFileSync(`db/migrations/meta/${latest.tag.slice(0, 4)}_snapshot.json`, "utf8"),
) as { tables: Record<string, unknown> };
const expectedMigrations = journal.entries.length;
const expectedTables = Object.keys(snapshot.tables).length;
// Explicit admin URL only; never load .env or use the application DATABASE_URL.
const profile = getWorktreeProfile();
const adminUrl = new URL(
  profile
    ? requireWorktreeDatabaseUrl(profile, "replay", process.env.WORKTREE_REPLAY_DATABASE_URL)
    : (process.argv[2] ?? ""),
);
if (
  !profile &&
  (adminUrl.hostname !== "127.0.0.1" ||
    adminUrl.port !== "55483" ||
    adminUrl.pathname !== "/postgres" ||
    adminUrl.search)
)
  throw new Error("Replay requires the separately provisioned loopback Stage 2 cluster.");
const markerUrl = profile
  ? requireWorktreeDatabaseUrl(profile, "test", process.env.TEST_DATABASE_URL)
  : "postgresql://bum_stage2_test:synthetic-test-only@127.0.0.1:55483/bum_stage2_test";
const markerPool = new Pool({ connectionString: markerUrl.toString() });
try {
  const marker = await markerPool.query(
    "select purpose from bum_test_safety.marker where purpose=$1",
    ["BUM disposable tests only"],
  );
  if (marker.rowCount !== 1) throw new Error("Disposable cluster marker missing.");
  if (profile) await verifyWorktreeDatabase(markerPool, profile, "test");
} finally {
  await markerPool.end();
}
const name = `bum_slice01_replay_${randomBytes(8).toString("hex")}`;
if (!/^bum_slice01_replay_[0-9a-f]+$/.test(name))
  throw new Error("Unsafe temporary database name.");
const admin = new Pool({ connectionString: adminUrl.toString() });
const replayUrl = new URL(adminUrl);
replayUrl.pathname = `/${name}`;
let created = false;
const replayPool = new Pool({ connectionString: replayUrl.toString() });
try {
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  await migrate(drizzle(replayPool), { migrationsFolder: "db/migrations" });
  const tables = await replayPool.query(
    "select count(*)::int as n from pg_tables where schemaname='public'",
  );
  const migrations = await replayPool.query(
    "select count(*)::int as n from drizzle.__drizzle_migrations",
  );
  if (tables.rows[0]?.n !== expectedTables || migrations.rows[0]?.n !== expectedMigrations)
    throw new Error("Unexpected replay schema or journal.");
  const expectedHashes = readMigrationFiles({ migrationsFolder: "db/migrations" }).map(
    ({ hash, folderMillis }) => ({ hash, created_at: String(folderMillis) }),
  );
  const applied = await replayPool.query(
    "select hash, created_at::text from drizzle.__drizzle_migrations order by id",
  );
  if (JSON.stringify(applied.rows) !== JSON.stringify(expectedHashes))
    throw new Error("Applied SQL hashes or journal order differ from the migration files.");
  console.log(
    `Fresh database replay passed: ${expectedMigrations} migrations, ${expectedTables} public tables; temporary database will be removed.`,
  );
} finally {
  await replayPool.end();
  if (created) await admin.query(`DROP DATABASE "${name}"`);
  await admin.end();
}
