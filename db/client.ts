import * as schema from "@/db/schema";
import { env } from "@/lib/env";
import { tryParseInstant } from "@/lib/progression/instant";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { drizzle } from "drizzle-orm/node-postgres";
import { types } from "pg";
import { createDatabasePool } from "./pool";

// Temporal precision contract (lib/progression/instant.ts): ordinary `pg` reads of timestamptz
// keep PostgreSQL's microseconds. The value is an `Instant`, a `Date` subclass, so existing callers
// are unaffected; anything outside the exact AD format (infinity, BC) uses pg's default parser.
// Drizzle supplies its own per-query parsers and hands text to its column mappers instead.
const defaultTimestamptz = types.getTypeParser(types.builtins.TIMESTAMPTZ);
types.setTypeParser(
  types.builtins.TIMESTAMPTZ,
  (value: string) => tryParseInstant(value) ?? defaultTimestamptz(value),
);

if (process.env.NODE_ENV === "test") {
  if (env.DATABASE_URL !== requireTestDatabaseUrl(process.env.TEST_DATABASE_URL)) {
    throw new Error("Refusing a test connection to the application database.");
  }
}

const pool = createDatabasePool(env.DATABASE_URL);

export const db = drizzle(pool, { schema });
