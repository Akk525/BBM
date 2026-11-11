import { db } from "@/db/client";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

describe("disposable database guard", () => {
  it.each([
    undefined,
    "postgresql://bum:password@localhost:5432/bum",
    "postgresql://bum_stage2_test:password@production.example/bum_stage2_test",
    "postgresql://bum_stage2_demo:password@localhost/bum_stage2_demo",
    "postgresql://bum_stage2_test:password@localhost/bum_stage2_test?host=production.example",
  ])("rejects missing, application, remote, demo, or redirected connections", (value) => {
    expect(() => requireTestDatabaseUrl(value)).toThrow();
  });
  it("accepts only the dedicated local test role/database", () => {
    const url = "postgresql://bum_stage2_test:password@127.0.0.1:55483/bum_stage2_test";
    expect(requireTestDatabaseUrl(url)).toBe(url);
  });
  it("refuses truncation when the application URL differs", async () => {
    const original = process.env.DATABASE_URL;
    try {
      process.env.DATABASE_URL = "postgresql://localhost/bum_stage2_demo";
      await expect(resetDb()).rejects.toThrow("Refusing reset");
    } finally {
      process.env.DATABASE_URL = original;
    }
  });
  it("refuses truncation without the disposable database marker", async () => {
    await db.execute(sql`DELETE FROM bum_test_safety.marker`);
    try {
      await expect(resetDb()).rejects.toThrow("disposable marker missing");
    } finally {
      await db.execute(
        sql`INSERT INTO bum_test_safety.marker VALUES ('BUM disposable tests only')`,
      );
    }
  });
});
