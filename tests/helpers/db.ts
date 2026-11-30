import { db } from "@/db/client";
import { TEST_DATABASE_MARKER, requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { getWorktreeProfile } from "@/lib/testing/worktree-profile";
import { sql } from "drizzle-orm";

/**
 * Truncate every application table. Safe to call when no tables exist yet.
 * Use in `beforeEach` for tests that touch the database.
 */
export async function resetDb(): Promise<void> {
  const url = requireTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  if (process.env.NODE_ENV !== "test" || process.env.DATABASE_URL !== url) {
    throw new Error("Refusing reset outside the dedicated test configuration.");
  }
  const marker = await db.execute<{ purpose: string }>(sql`
    SELECT purpose FROM bum_test_safety.marker WHERE purpose = ${TEST_DATABASE_MARKER}
  `);
  if (marker.rows.length !== 1) throw new Error("Refusing reset: disposable marker missing.");
  const profile = getWorktreeProfile();
  if (profile) {
    const match = await db.execute(
      sql`SELECT 1 FROM bum_test_safety.profile WHERE name = ${profile.name}`,
    );
    if (match.rows.length !== 1)
      throw new Error("Refusing reset: disposable profile marker missing.");
  }
  const result = await db.execute<{ tablename: string }>(sql`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '__drizzle_migrations'
  `);
  const tables = result.rows.map((r) => `"public"."${r.tablename.replaceAll('"', '""')}"`);
  if (tables.length === 0) return;
  await db.execute(sql.raw(`TRUNCATE TABLE ${tables.join(", ")} RESTART IDENTITY CASCADE`));
}
