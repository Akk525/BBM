import { db } from "@/db/client";
import { authNonce, session } from "@/db/schema";
import { createVerifyHandler } from "@/lib/auth/verify";
import { envSchema, parseEnv } from "@/lib/env";
import { parseAppOrigin } from "@/lib/http/app-origin";
import { OriginMismatchError, assertSameOriginHeaders } from "@/lib/http/origin";
import { middleware } from "@/middleware";
import { NextRequest } from "next/server";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

// tests/setup.ts configures this as APP_ORIGIN.
const ORIGIN = "https://bum.example.com";
/** What `next start` reports as request.url behind a proxy. */
const INTERNAL = "http://localhost:3000/api/auth/verify";

describe("APP_ORIGIN configuration", () => {
  it.each([
    "https://workspace.example.com",
    "https://workspace.example.com:8443",
    "https://localhost:3443",
    "http://localhost:3000",
    "http://127.0.0.1:3004",
  ])("accepts %s", (value) => expect(parseAppOrigin(value).origin).toBe(value));

  it.each([
    ["empty", ""],
    ["no scheme", "workspace.example.com"],
    ["hosted http", "http://workspace.example.com"],
    ["LAN http", "http://192.168.1.10:3000"],
    ["localhost lookalike", "http://localhost.example.com"],
    ["other scheme", "ftp://workspace.example.com"],
    ["opaque scheme", "javascript:alert(1)"],
    ["trailing slash", "https://workspace.example.com/"],
    ["path", "https://workspace.example.com/login"],
    ["query", "https://workspace.example.com?x=1"],
    ["fragment", "https://workspace.example.com#x"],
    ["credentials", "https://user:pass@workspace.example.com"],
    ["default port", "https://workspace.example.com:443"],
    ["invalid port", "https://workspace.example.com:99999"],
    ["uppercase", "https://Workspace.example.com"],
    ["wildcard", "https://*.example.com"],
    ["trailing dot", "https://workspace.example.com."],
    ["list", "https://a.example.com,https://b.example.com"],
    ["whitespace", " https://workspace.example.com"],
    ["null", "null"],
  ])("rejects %s", (_label, value) => expect(() => parseAppOrigin(value)).toThrow());

  it("fails closed when missing or invalid, in every environment", () => {
    const base = {
      DATABASE_URL: "postgresql://localhost/test",
      AUTH_STATE_SECRET: "a".repeat(32),
      MAINNET_RPC_URL: "https://rpc.example.com",
    };
    for (const NODE_ENV of ["development", "test", "production"]) {
      expect(envSchema.safeParse({ ...base, NODE_ENV }).success).toBe(false);
      expect(
        envSchema.safeParse({ ...base, NODE_ENV, APP_ORIGIN: "http://workspace.example.com" })
          .success,
      ).toBe(false);
      expect(envSchema.safeParse({ ...base, NODE_ENV, APP_ORIGIN: ORIGIN }).success).toBe(true);
    }
  });
});

describe("configuration errors", () => {
  it("name the setting and never print a value", () => {
    const secret = "short-secret";
    let message = "";
    try {
      parseEnv({ AUTH_STATE_SECRET: secret, DATABASE_URL: "not-a-url" });
    } catch (error) {
      message = String(error);
    }
    for (const key of ["APP_ORIGIN", "AUTH_STATE_SECRET", "DATABASE_URL", "MAINNET_RPC_URL"])
      expect(message).toContain(key);
    expect(message).not.toContain(secret);
    expect(message).not.toContain("not-a-url");
  });
});

describe("signed-out redirect", () => {
  it("uses the public origin, not the server's own address", async () => {
    const response = middleware(new NextRequest("http://localhost:3000/projects?view=board"));
    expect(response.headers.get("location")).toBe(
      `${ORIGIN}/login?next=${encodeURIComponent("/projects?view=board")}`,
    );
  });
});

describe("same-origin check", () => {
  const check = (headers: Record<string, string>) => assertSameOriginHeaders(new Headers(headers));

  it("accepts the configured origin whatever address the proxy used", () => {
    expect(() => check({ origin: ORIGIN, host: "10.0.0.4:3000" })).not.toThrow();
  });

  it.each([
    ["foreign origin with matching host", "https://evil.example.com"],
    ["scheme", "http://bum.example.com"],
    ["port", "https://bum.example.com:8443"],
    ["subdomain", "https://a.bum.example.com"],
    ["opaque origin", "null"],
  ])("rejects a different %s even when every forwarding header agrees", (_label, origin) => {
    const host = origin === "null" ? "null" : new URL(origin).host;
    expect(() =>
      check({ origin, host, "x-forwarded-host": host, forwarded: `host=${host};proto=https` }),
    ).toThrow(OriginMismatchError);
  });

  it("rejects a missing origin", () => {
    expect(() => check({ host: "bum.example.com" })).toThrow(OriginMismatchError);
  });
});

describe("SIWE verification against APP_ORIGIN", () => {
  const wallet = privateKeyToAccount(generatePrivateKey());
  let attempt = 0;
  let verifySignature: ReturnType<typeof vi.fn>;

  async function signIn(
    fields: { domain?: string; uri?: string; scheme?: string } = {},
    headers: Record<string, string> = {},
  ) {
    const now = new Date();
    const nonce = `originNonce${++attempt}x${now.getTime()}`;
    const expirationTime = new Date(now.getTime() + 600_000);
    await db
      .insert(authNonce)
      .values({ nonce, createdAt: now, expiresAt: expirationTime, issuedToIp: "203.0.113.1" });
    const message = createSiweMessage({
      address: wallet.address,
      chainId: 1,
      domain: "bum.example.com",
      uri: ORIGIN,
      version: "1",
      nonce,
      issuedAt: now,
      expirationTime,
      ...fields,
    });
    const response = await createVerifyHandler({
      verifySignature: verifySignature as never,
      cookieStore: { set: vi.fn() } as never,
    })(
      new Request(INTERNAL, {
        method: "POST",
        headers: { origin: ORIGIN, host: "localhost:3000", ...headers },
        body: JSON.stringify({ message, signature: await wallet.signMessage({ message }) }),
      }),
    );
    const consumed = (await db.select().from(authNonce)).find((row) => row.nonce === nonce);
    return {
      status: response.status,
      body: response.status === 204 ? null : await response.json(),
      consumed: Boolean(consumed?.consumedAt),
    };
  }

  beforeEach(async () => {
    await resetDb();
    verifySignature = vi.fn((parameters) => verifyMessage(parameters));
    const memberId = await addPerson("Origin Member", "member");
    const { walletIdentity } = await import("@/db/schema");
    await db.insert(walletIdentity).values({ memberId, address: wallet.address.toLowerCase() });
  });

  it("accepts the canonical origin although the server sees its own internal address", async () => {
    expect(await signIn()).toEqual({ status: 204, body: null, consumed: true });
    expect(await signIn({ scheme: "https" })).toMatchObject({ status: 204 });
  });

  it.each([
    ["domain", { domain: "evil.example.com" }],
    ["internal domain", { domain: "localhost:3000", uri: "http://localhost:3000" }],
    ["domain port", { domain: "bum.example.com:8443" }],
    ["URI host", { uri: "https://evil.example.com" }],
    ["URI scheme", { uri: "http://bum.example.com" }],
    ["URI port", { uri: "https://bum.example.com:8443" }],
    ["message scheme", { scheme: "http" }],
  ])("rejects a mismatched %s before the nonce or signature is used", async (_label, fields) => {
    expect(await signIn(fields)).toEqual({
      status: 401,
      body: { code: "domain_mismatch" },
      consumed: false,
    });
    expect(verifySignature).not.toHaveBeenCalled();
    expect(await db.select().from(session)).toEqual([]);
  });

  it("never lets forwarding headers choose the origin", async () => {
    const forged = {
      host: "evil.example.com",
      "x-forwarded-host": "evil.example.com",
      "x-forwarded-proto": "https",
      forwarded: "host=evil.example.com;proto=https",
    };
    const evil = { domain: "evil.example.com", uri: "https://evil.example.com" };
    expect(await signIn(evil, forged)).toMatchObject({ body: { code: "domain_mismatch" } });
    expect(await signIn(evil, { ...forged, origin: evil.uri })).toMatchObject({
      status: 403,
      body: { code: "origin_mismatch" },
    });
    expect(await signIn({}, forged)).toMatchObject({ status: 204 });
  });
});
