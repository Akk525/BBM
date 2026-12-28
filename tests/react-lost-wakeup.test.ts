import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * React bundled with Next.js can lose the wake-up of data that finishes while React is rendering
 * (facebook/react#36134). The transition then never commits, so a save dialog stays on "Saving…"
 * although the server stored the record. patches/next@*.patch carries the upstream fix.
 * This runs React's own function from the installed files. pnpm worktree save-dialogs covers the
 * behavior in a browser.
 */
const next = dirname(createRequire(import.meta.url).resolve("next/package.json"));
const LANE = 2048;
const RENDERING = 2;
const SUSPENDED_WITH_DELAY = 4;

function pingWhile(file: string, executionContext: number) {
  const source = readFileSync(join(next, "dist/compiled/react-dom/cjs", file), "utf8");
  const start = source.search(/^ *function pingSuspendedRoot\(/m);
  const indent = source.slice(start).match(/^ */)?.[0] ?? "";
  const body = source.slice(start, source.indexOf(`\n${indent}}`, start) + indent.length + 2);
  // Declared by React's module scope. Both spellings of the clock are covered.
  return new Function(
    "root",
    "executionContext",
    `let workInProgressRoot = root, workInProgressRootRenderLanes = ${LANE},
       workInProgressRootExitStatus = ${SUSPENDED_WITH_DELAY}, workInProgressRootPingedLanes = 0,
       workInProgressSuspendedRetryLanes = 0, globalMostRecentFallbackTime = 0, restarted = false;
     const RenderContext = ${RENDERING}, NoContext = 0, RootSuspended = 3,
       RootSuspendedWithDelay = ${SUSPENDED_WITH_DELAY}, FALLBACK_THROTTLE_MS = 300,
       ReactSharedInternals = { actQueue: null }, now = () => 0, now$1 = now,
       isConcurrentActEnvironment = () => false, startPingTimerByLanes = () => {},
       ensureRootIsScheduled = () => {}, prepareFreshStack = () => { restarted = true; };
     ${body}
     pingSuspendedRoot(root, {}, ${LANE});
     return { recorded: workInProgressRootPingedLanes, restarted };`,
  )({ pingCache: null, suspendedLanes: 0, pingedLanes: 0, warmLanes: 0 }, executionContext);
}

describe.each([
  "react-dom-client.production.js",
  "react-dom-client.development.js",
  "react-dom-profiling.profiling.js",
  "react-dom-profiling.development.js",
])("%s", (file) => {
  it("records a wake-up that arrives during rendering", () => {
    expect(pingWhile(file, RENDERING)).toEqual({ recorded: LANE, restarted: false });
  });
  it("still restarts for a wake-up between renders", () => {
    expect(pingWhile(file, 0)).toEqual({ recorded: 0, restarted: true });
  });
});
