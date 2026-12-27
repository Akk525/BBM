import { TEST_DATABASE_MARKER, requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { verifyWorktreeDatabase } from "@/lib/testing/worktree-database";
import { getWorktreeProfile } from "@/lib/testing/worktree-profile";
import { Pool } from "pg";

// Deliberately do not load .env: it may point at development or club data.
process.env.DATABASE_URL = requireTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.APP_ORIGIN = "https://bum.example.com";
process.env.TRUSTED_PROXY = "railway";
process.env.AUTH_STATE_SECRET = "synthetic-test-secret-not-for-production-0000000000";
process.env.MAINNET_RPC_URL = "https://rpc.example.invalid";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const result = await pool.query("SELECT purpose FROM bum_test_safety.marker WHERE purpose = $1", [
    TEST_DATABASE_MARKER,
  ]);
  if (result.rowCount !== 1) throw new Error("Disposable test database marker is missing.");
  const profile = getWorktreeProfile();
  if (profile) await verifyWorktreeDatabase(pool, profile, "test");
} finally {
  await pool.end();
}
