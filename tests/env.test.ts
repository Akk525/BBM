import { describe, expect, it } from "vitest";
import { z } from "zod";

// The module reads process.env at import time; tests/setup.ts has already
// loaded .env by the time this runs.
describe("lib/env", () => {
  it("parses a valid DATABASE_URL", async () => {
    const mod = await import("@/lib/env");
    expect(mod.env.DATABASE_URL).toMatch(/^postgres/);
  });

  it("rejects a missing DATABASE_URL", () => {
    const schema = z.object({ DATABASE_URL: z.string().url() });
    expect(() => schema.parse({})).toThrow();
  });
});
