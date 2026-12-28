import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import LoginPage from "@/app/login/page";
import { signInDestination } from "@/lib/http/origin";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://bum.example.com";
const HOME = `${ORIGIN}/`;

describe("where sign-in may send someone", () => {
  it.each([
    ["/projects", "/projects"],
    ["/projects?view=board&q=a%20b#task-1", "/projects?view=board&q=a%20b#task-1"],
    ["/calendar?month=2026-12", "/calendar?month=2026-12"],
    ["/teams/1?tab=board&task=2", "/teams/1?tab=board&task=2"],
    // An address inside a value is only text.
    ["/organizations?q=https://evil.example/x", "/organizations?q=https://evil.example/x"],
    ["/organizations?q=//evil.example", "/organizations?q=//evil.example"],
    // A path that begins with two slashes stays on our host when the address is absolute.
    ["/.//evil.example/x", "//evil.example/x"],
    ["/x/../..//evil.example", "//evil.example"],
  ])("keeps %j inside the site", (value, path) => {
    expect(signInDestination(value)).toBe(ORIGIN + path);
    expect(new URL(signInDestination(value)).origin).toBe(ORIGIN);
  });

  it.each([
    "//evil.example/x",
    "/\\evil.example/x",
    "\\\\evil.example/x",
    "\\/evil.example/x",
    "/\t/evil.example/x",
    "/\n/evil.example/x",
    "/\r\\evil.example/x",
    "\t//evil.example/x",
    " //evil.example/x",
    "///evil.example/x",
    "https://evil.example/x",
    "HTTPS:evil.example",
    "https:/evil.example",
    "http://bum.example.com/projects",
    "https://bum.example.com:8443/projects",
    "https://bum.example.com@evil.example/",
    "https://bum.example.com.evil.example/",
    "javascript:alert(1)",
    "data:text/html,x",
    "//",
    "/\\",
    "//[",
    "projects",
    "",
    null,
    undefined,
    ["/projects", "//evil.example"],
    { toString: () => "/projects" },
  ])("sends %j to Home", (value) => {
    expect(signInDestination(value)).toBe(HOME);
  });

  it.each([
    "/login",
    "/login?next=/login",
    "/login/",
    "/x/../login",
    "/api/tasks",
    "/api/auth/nonce",
  ])("does not return to %j, which is not a page to land on", (value) =>
    expect(signInDestination(value)).toBe(HOME),
  );

  it("keeps a page whose name only starts the same way", () => {
    expect(signInDestination("/login-help")).toBe(`${ORIGIN}/login-help`);
  });

  it("is decided on the server and passed to the sign-in screen", async () => {
    const destination = async (next?: string | string[]) => {
      const page = (await LoginPage({
        searchParams: Promise.resolve(next === undefined ? {} : { next }),
      })) as ReactElement<{ destination: string }>;
      return page.props.destination;
    };
    expect(await destination("/\\evil.example/x")).toBe(HOME);
    expect(await destination(["/a", "/b"])).toBe(HOME);
    expect(await destination()).toBe(HOME);
    expect(await destination("/projects?x=1")).toBe(`${ORIGIN}/projects?x=1`);
  });

  it("is the only place in the interface that reads the requested page", () => {
    const readers = readdirSync("app", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) =>
        /get\("next"\)|\bnext\b.*searchParams|signInDestination/.test(
          readFileSync(join("app", file), "utf8"),
        ),
      );
    expect(readers).toEqual(["login/page.tsx"]);
  });
});
