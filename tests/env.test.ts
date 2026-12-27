import { describe, expect, it } from "vitest";

// tests/setup.ts supplies isolated synthetic configuration before module imports.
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
        APP_ORIGIN: "https://workspace.example.com",
        AUTH_STATE_SECRET: "a".repeat(32),
        MAINNET_RPC_URL: "https://rpc.example.com",
      }),
    ).toThrow();
  });

  it("rejects missing or malformed auth configuration", async () => {
    const { envSchema } = await import("@/lib/env");
    expect(() =>
      envSchema.parse({
        APP_ORIGIN: "https://workspace.example.com",
        DATABASE_URL: "postgresql://localhost/test",
      }),
    ).toThrow();
    expect(() =>
      envSchema.parse({
        APP_ORIGIN: "https://workspace.example.com",
        DATABASE_URL: "postgresql://localhost/test",
        AUTH_STATE_SECRET: "too-short",
        MAINNET_RPC_URL: "not-a-url",
      }),
    ).toThrow();
  });
});
