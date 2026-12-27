import { GET } from "@/app/api/auth/nonce/route";
import { db } from "@/db/client";
import { authNonce, rateLimitWindow } from "@/db/schema";
import { createVerifyHandler } from "@/lib/auth/verify";
import { env, envSchema } from "@/lib/env";
import { UNKNOWN_CLIENT, getClientIp } from "@/lib/http/client-ip";
import {
  ADDRESS_RATE_LIMIT,
  IP_RATE_LIMIT,
  UNKNOWN_CLIENT_RATE_LIMIT,
  normalizeRateLimitSubject,
} from "@/lib/ratelimit";
import { createSiweMessage } from "viem/siwe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const ip = (headers: Record<string, string>) => getClientIp(new Headers(headers));
const nonce = (headers: Record<string, string>) =>
  GET(new Request("http://localhost/api/auth/nonce", { headers }));

// Keep every call in one fixed window, so a minute boundary cannot reset a count mid-test.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T12:00:10Z") });
});
afterEach(() => {
  env.TRUSTED_PROXY = "railway";
  vi.useRealTimers();
});

describe("client address trust boundary", () => {
  it("defaults to trusting nothing and rejects an unknown proxy name", () => {
    const base = {
      APP_ORIGIN: "https://workspace.example.com",
      DATABASE_URL: "postgresql://localhost/test",
      AUTH_STATE_SECRET: "a".repeat(32),
      MAINNET_RPC_URL: "https://rpc.example.com",
    };
    expect(envSchema.parse(base).TRUSTED_PROXY).toBe("none");
    expect(envSchema.safeParse({ ...base, TRUSTED_PROXY: "all" }).success).toBe(false);
  });

  it("reads only the header Railway sets", () => {
    expect(ip({ "x-real-ip": "203.0.113.7" })).toBe("203.0.113.7");
    expect(ip({ "x-real-ip": "2001:DB8::1" })).toBe("2001:db8::1");
    const spoofed = {
      "x-forwarded-for": "198.51.100.1",
      forwarded: "for=198.51.100.1",
      "cf-connecting-ip": "198.51.100.1",
      "true-client-ip": "198.51.100.1",
    };
    expect(ip({ ...spoofed, "x-real-ip": "203.0.113.7" })).toBe("203.0.113.7");
    expect(ip(spoofed)).toBe(UNKNOWN_CLIENT);
  });

  it.each([
    ["missing", {}],
    ["empty", { "x-real-ip": "" }],
    ["repeated by a proxy that appends", { "x-real-ip": "198.51.100.1, 203.0.113.7" }],
    ["not an address", { "x-real-ip": "admin" }],
    ["address with port", { "x-real-ip": "203.0.113.7:443" }],
  ])("treats a %s value as unknown", (_label, headers) =>
    expect(ip(headers as Record<string, string>)).toBe(UNKNOWN_CLIENT),
  );

  it("trusts no header without a configured proxy", () => {
    env.TRUSTED_PROXY = "none";
    expect(ip({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "203.0.113.7" })).toBe(
      UNKNOWN_CLIENT,
    );
  });

  it("groups IPv6 by /64 and unwraps IPv4 written as IPv6", () => {
    const subject = normalizeRateLimitSubject;
    expect(subject("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(subject("2001:0db8:0001:0002:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:2::/64");
    expect(subject("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
    expect(subject("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(subject("::1")).toBe("0:0:0:0::/64");
    expect(subject("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(subject("64:ff9b::203.0.113.7")).toBe("64:ff9b:0:0::/64");
    expect(subject("203.0.113.7")).toBe("203.0.113.7");
  });
});

describe("rate limits behind the trust boundary", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("cannot be avoided by changing X-Forwarded-For", async () => {
    const statuses: number[] = [];
    for (let call = 0; call <= IP_RATE_LIMIT; call += 1)
      statuses.push(
        (await nonce({ "x-real-ip": "203.0.113.7", "x-forwarded-for": `198.51.100.${call}` }))
          .status,
      );
    expect(statuses).toEqual([...Array(IP_RATE_LIMIT).fill(200), 429]);
    // Another real visitor is unaffected.
    expect((await nonce({ "x-real-ip": "203.0.113.8" })).status).toBe(200);
  });

  it("cannot be avoided by moving within one IPv6 /64", async () => {
    let last = 0;
    for (let call = 0; call <= IP_RATE_LIMIT; call += 1)
      last = (await nonce({ "x-real-ip": `2001:db8:1:2::${call + 1}` })).status;
    expect(last).toBe(429);
  });

  it("still limits visitors without a trusted address, as one shared group", async () => {
    env.TRUSTED_PROXY = "none";
    const statuses: number[] = [];
    for (let call = 0; call <= UNKNOWN_CLIENT_RATE_LIMIT; call += 1)
      statuses.push((await nonce({ "x-real-ip": `198.51.100.${call}` })).status);
    expect(statuses).toEqual([...Array(UNKNOWN_CLIENT_RATE_LIMIT).fill(200), 429]);
    expect((await db.select().from(rateLimitWindow)).map((row) => row.subject)).toEqual([
      UNKNOWN_CLIENT,
    ]);
    expect(new Set((await db.select().from(authNonce)).map((row) => row.issuedToIp))).toEqual(
      new Set([UNKNOWN_CLIENT]),
    );
  });

  it("keeps the wallet limit when each request comes from a new address", async () => {
    const now = new Date();
    const codes: string[] = [];
    for (let call = 0; call <= ADDRESS_RATE_LIMIT; call += 1) {
      const response = await createVerifyHandler({ verifySignature: async () => false })(
        new Request("http://localhost:3000/api/auth/verify", {
          method: "POST",
          headers: { origin: "https://bum.example.com", "x-real-ip": `203.0.113.${call}` },
          body: JSON.stringify({
            signature: "0xab",
            message: createSiweMessage({
              address: "0x5555555555555555555555555555555555555555",
              chainId: 1,
              domain: "bum.example.com",
              uri: "https://bum.example.com",
              version: "1",
              nonce: `walletLimit${call}`,
              issuedAt: now,
            }),
          }),
        }),
      );
      codes.push(((await response.json()) as { code: string }).code);
    }
    expect(codes).toEqual([...Array(ADDRESS_RATE_LIMIT).fill("nonce_unknown"), "rate_limited"]);
  });
});
