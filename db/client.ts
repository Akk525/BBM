import * as schema from "@/db/schema";
import { env } from "@/lib/env";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

if (process.env.NODE_ENV === "test") {
  if (env.DATABASE_URL !== requireTestDatabaseUrl(process.env.TEST_DATABASE_URL)) {
    throw new Error("Refusing a test connection to the application database.");
  }
}

const pool = new Pool({ connectionString: env.DATABASE_URL });

export const db = drizzle(pool, { schema });
