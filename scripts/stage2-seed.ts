import { Pool } from "pg";
import { verifyWorktreeDatabase } from "../lib/testing/worktree-database";
import { getWorktreeProfile, requireWorktreeDatabaseUrl } from "../lib/testing/worktree-profile";

const profile = getWorktreeProfile();
const url = new URL(process.env.DATABASE_URL ?? "");
if (profile) {
  requireWorktreeDatabaseUrl(profile, "demo", process.env.DATABASE_URL);
} else if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "55483" ||
  url.pathname !== "/bum_stage2_demo" ||
  url.username !== "bum_stage2_demo"
)
  throw new Error("Demo seeding requires the dedicated local demo database.");
const pool = new Pool({ connectionString: url.toString() });
try {
  const marker = await pool.query("SELECT purpose FROM bum_demo_safety.marker WHERE purpose = $1", [
    "BUM synthetic Stage 2 demo only",
  ]);
  if (marker.rowCount !== 1) throw new Error("Demo database marker missing.");
  if (profile) await verifyWorktreeDatabase(pool, profile, "demo");
  const { db } = await import("../db/client");
  const { seedStage2Fixture } = await import("../lib/testing/stage2-fixture");
  await db.transaction((tx) => seedStage2Fixture(tx));
  console.log(
    "Seeded synthetic Stage 2 identities. Demo Casey starts without assignments on a fresh cluster.",
  );
} finally {
  await pool.end();
}
// The application's pool is intentionally process-scoped.
process.exit(0);
