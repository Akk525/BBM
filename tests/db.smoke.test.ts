import { db } from "@/db/client";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

describe("database", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("connects and runs a query", async () => {
    const result = await db.execute<{ one: number }>(sql`SELECT 1 AS one`);
    expect(Number(result.rows[0]?.one)).toBe(1);
  });

  it("resetDb resolves on an empty schema", async () => {
    await expect(resetDb()).resolves.toBeUndefined();
  });
});
