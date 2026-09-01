import { db } from "@/db/client";
import { sql } from "drizzle-orm";

/**
 * Truncate every application table. Safe to call when no tables exist yet.
 * Use in `beforeEach` for tests that touch the database.
 */
export async function resetDb(): Promise<void> {
  const result = await db.execute<{ tablename: string }>(sql`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '__drizzle_migrations'
  `);
  const tables = result.rows.map((r) => `"${r.tablename}"`);
  if (tables.length === 0) return;
  await db.execute(sql.raw(`TRUNCATE TABLE ${tables.join(", ")} RESTART IDENTITY CASCADE`));
}
