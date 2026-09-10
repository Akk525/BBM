import { db } from "@/db/client";
import { authNonce } from "@/db/schema";
import {
  ADDRESS_RATE_LIMIT,
  IP_RATE_LIMIT,
  RATE_LIMIT_WINDOW_MS,
  check,
  normalizeRateLimitSubject,
} from "@/lib/ratelimit";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

describe("fixed-window rate limiter", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("denies the N+1 call within a window", async () => {
    const now = new Date("2026-09-09T12:00:30Z");
    for (let call = 1; call <= IP_RATE_LIMIT; call += 1) {
      const result = await check("auth:nonce", "203.0.113.10", { now });
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(IP_RATE_LIMIT - call);
    }

    const denied = await check("auth:nonce", "203.0.113.10", { now });
    expect(denied.allowed).toBe(false);
    expect(denied.remaining).toBe(0);
  });

  it("starts a fresh count when the fixed window rolls over", async () => {
    const firstWindow = new Date("2026-09-09T12:00:59Z");
    for (let call = 0; call <= IP_RATE_LIMIT; call += 1) {
      await check("auth:nonce", "203.0.113.11", { now: firstWindow });
    }

    const nextWindow = new Date(firstWindow.getTime() + RATE_LIMIT_WINDOW_MS);
    const result = await check("auth:nonce", "203.0.113.11", { now: nextWindow });
    expect(result).toMatchObject({ allowed: true, remaining: IP_RATE_LIMIT - 1 });
  });

  it("tracks IP and address subjects independently with different limits", async () => {
    const now = new Date("2026-09-09T12:00:30Z");
    const address = "0x5555555555555555555555555555555555555555";

    for (let call = 0; call < ADDRESS_RATE_LIMIT; call += 1) {
      expect((await check("auth:verify", address, { now })).allowed).toBe(true);
    }
    expect((await check("auth:verify", address, { now })).allowed).toBe(false);
    expect((await check("auth:verify", "203.0.113.12", { now })).allowed).toBe(true);
  });

  it("normalizes subjects before selecting their window", async () => {
    expect(normalizeRateLimitSubject(" 0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA ")).toBe(
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );
  });
});

describe("nonce endpoint rate limiting", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("returns 429 without minting another nonce after the IP limit", async () => {
    const { GET } = await import("@/app/api/auth/nonce/route");
    const request = () =>
      new Request("http://localhost/api/auth/nonce", {
        headers: { "x-forwarded-for": "203.0.113.13" },
      });

    for (let call = 0; call < IP_RATE_LIMIT; call += 1) {
      expect((await GET(request())).status).toBe(200);
    }
    const denied = await GET(request());

    expect(denied.status).toBe(429);
    expect(denied.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(await db.select().from(authNonce)).toHaveLength(IP_RATE_LIMIT);
  });
});
