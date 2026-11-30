import { db } from "@/db/client";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { getWorktreeProfile } from "@/lib/testing/worktree-profile";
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
    const port = getWorktreeProfile()?.pgPort ?? 55483;
    const url = `postgresql://bum_stage2_test:password@127.0.0.1:${port}/bum_stage2_test`;
    expect(requireTestDatabaseUrl(url)).toBe(url);
  });
  it.runIf(Boolean(getWorktreeProfile()))("refuses Stage 2 and the other worktree", () => {
    const profile = getWorktreeProfile();
    for (const port of [55483, profile?.pgPort === 55484 ? 55485 : 55484]) {
      expect(() =>
        requireTestDatabaseUrl(
          `postgresql://bum_stage2_test:password@127.0.0.1:${port}/bum_stage2_test`,
        ),
      ).toThrow("assigned loopback test database");
    }
  });
  it.runIf(Boolean(getWorktreeProfile()))("refuses a mismatched profile marker", async () => {
    const profile = getWorktreeProfile();
    await db.execute(sql`UPDATE bum_test_safety.profile SET name = 'different-profile'`);
    try {
      await expect(resetDb()).rejects.toThrow("disposable profile marker missing");
    } finally {
      await db.execute(sql`UPDATE bum_test_safety.profile SET name = ${profile?.name}`);
    }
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
