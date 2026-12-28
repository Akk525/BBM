import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  THEME_SCRIPT_HASH,
  contentSecurityPolicy,
  strictTransportSecurity,
} from "@/lib/http/security-headers";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { middleware } from "@/middleware";
import nextConfig from "@/next.config";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const hosted = new URL("https://workspace.example.com");
const local = new URL("http://localhost:3000");
const directive = (policy: string, name: string) =>
  policy.split("; ").find((part) => part.split(" ")[0] === name);
const visit = (path: string, cookie = "") =>
  middleware(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } }));

describe("content security policy", () => {
  it("allows the theme script by its exact hash", () => {
    const hash = createHash("sha256").update(THEME_INIT_SCRIPT).digest("base64");
    expect(THEME_SCRIPT_HASH).toBe(`sha256-${hash}`);
  });

  it("blocks unlisted scripts, framing, plugins and foreign form targets in production", () => {
    const policy = contentSecurityPolicy("abc", hosted, false);
    const scripts = directive(policy, "script-src") ?? "";
    expect(scripts).toContain("'nonce-abc'");
    expect(scripts).not.toMatch(/unsafe-inline|unsafe-eval|https?:|\*/);
    for (const name of ["frame-ancestors", "object-src", "base-uri", "frame-src"])
      expect(directive(policy, name)).toBe(`${name} 'none'`);
    expect(directive(policy, "form-action")).toBe("form-action 'self'");
    expect(directive(policy, "connect-src")).not.toMatch(/ws:\/\/|\*/);
    expect(policy).toContain("upgrade-insecure-requests");
  });

  it("relaxes only what local development needs", () => {
    const policy = contentSecurityPolicy("abc", local, true);
    expect(policy).toContain("'unsafe-eval'");
    expect(policy).toContain("ws://localhost:3000");
    expect(policy).not.toContain("upgrade-insecure-requests");
    expect(contentSecurityPolicy("abc", local, false)).not.toContain("'unsafe-eval'");
  });

  it("enforces HTTPS for a year on this host only, never on a local one", () => {
    expect(strictTransportSecurity(hosted)).toBe("max-age=31536000");
    expect(strictTransportSecurity(local)).toBeNull();
    expect(strictTransportSecurity(new URL("https://localhost:3443"))).toBeNull();
  });
});

describe("responses", () => {
  it("carry an enforced policy with a new nonce each time, including redirects", () => {
    const responses = [visit("/login"), visit("/login"), visit("/projects")];
    const policies = responses.map((response) => {
      expect(response.headers.has("content-security-policy-report-only")).toBe(false);
      expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
      return response.headers.get("content-security-policy");
    });
    expect(new Set(policies).size).toBe(3);
    // Next.js finds the nonce in the forwarded request policy.
    expect(responses[0]?.headers.get("x-middleware-request-content-security-policy")).toBe(
      policies[0],
    );
  });

  it("add the fixed headers to every path", async () => {
    const [rule] = (await nextConfig.headers?.()) ?? [];
    expect(rule?.source).toBe("/:path*");
    expect(Object.fromEntries((rule?.headers ?? []).map(({ key, value }) => [key, value]))).toEqual(
      {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "same-origin",
        "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      },
    );
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

describe("sign-in redirect", () => {
  const redirected = (path: string, cookie?: string) =>
    visit(path, cookie).headers.get("location") !== null;

  it("leaves only sign-in, access requests, the two checks and the block art public", () => {
    for (const path of [
      "/login",
      "/access-request",
      "/api/auth/nonce",
      "/api/health",
      "/api/ready",
      "/blocks/hill.svg",
    ])
      expect(redirected(path), path).toBe(false);
    for (const path of [
      "/",
      "/projects",
      "/admin/access",
      "/api/tasks",
      "/api/healthz",
      "/api/ready/x",
      "/blocks",
      "/blocks/../projects",
      "/blocks/x/projects",
    ])
      expect(redirected(path), path).toBe(true);
    expect(redirected("/projects", "br_session=x")).toBe(false);
  });

  it("leaves the redirect to each page's guard on 127.0.0.1", () => {
    vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3000");
    expect(redirected("/projects")).toBe(false);
    vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
    expect(redirected("/projects")).toBe(true);
    vi.unstubAllEnvs();
    // That is safe only while every page except these two checks its own session.
    const unguarded = readdirSync("app", { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith("page.tsx"))
      .filter(
        (file) =>
          !/requirePagePrincipal|if \(!authenticated\) redirect\("\/login/.test(
            readFileSync(join("app", file), "utf8"),
          ),
      );
    expect(unguarded.sort()).toEqual(["access-request/page.tsx", "login/page.tsx"]);
  });
});
