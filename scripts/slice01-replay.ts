import { randomBytes } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

// Explicit admin URL only; never load .env or use the application DATABASE_URL.
const adminUrl = new URL(process.argv[2] ?? "");
if (
  adminUrl.hostname !== "127.0.0.1" ||
  adminUrl.port !== "55483" ||
  adminUrl.pathname !== "/postgres" ||
  adminUrl.search
)
  throw new Error("Replay requires the separately provisioned loopback Stage 2 cluster.");
const markerUrl = new URL(
  "postgresql://bum_stage2_test:synthetic-test-only@127.0.0.1:55483/bum_stage2_test",
);
const markerPool = new Pool({ connectionString: markerUrl.toString() });
try {
  const marker = await markerPool.query(
    "select purpose from bum_test_safety.marker where purpose=$1",
    ["BUM disposable tests only"],
  );
  if (marker.rowCount !== 1) throw new Error("Disposable cluster marker missing.");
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
  if (tables.rows[0]?.n !== 21 || migrations.rows[0]?.n !== 10)
    throw new Error("Unexpected replay schema or journal.");
  console.log(
    "Fresh database replay passed: 10 migrations, 21 public tables; temporary database will be removed.",
  );
} finally {
  await replayPool.end();
  if (created) await admin.query(`DROP DATABASE "${name}"`);
  await admin.end();
}
