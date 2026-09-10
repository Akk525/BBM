import { describe, expect, it } from "vitest";

// The module reads process.env at import time; tests/setup.ts has already
// loaded .env by the time this runs.
describe("lib/env", () => {
  it("parses all required values", async () => {
    const mod = await import("@/lib/env");
    expect(mod.env.DATABASE_URL).toMatch(/^postgres/);
    expect(mod.env.AUTH_STATE_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(mod.env.MAINNET_RPC_URL).toMatch(/^https?:/);
  });

  it("rejects a missing DATABASE_URL", async () => {
    const { envSchema } = await import("@/lib/env");
    expect(() =>
      envSchema.parse({
        AUTH_STATE_SECRET: "a".repeat(32),
        MAINNET_RPC_URL: "https://rpc.example.com",
      }),
    ).toThrow();
  });

  it("rejects missing or malformed auth configuration", async () => {
    const { envSchema } = await import("@/lib/env");
    expect(() => envSchema.parse({ DATABASE_URL: "postgresql://localhost/test" })).toThrow();
    expect(() =>
      envSchema.parse({
        DATABASE_URL: "postgresql://localhost/test",
        AUTH_STATE_SECRET: "too-short",
        MAINNET_RPC_URL: "not-a-url",
      }),
    ).toThrow();
  });
});
