# Dependency patches

Changes this repository makes to published packages. pnpm applies them from `patches/` on install, as
listed under `pnpm.patchedDependencies` in `package.json`. Avoid adding more: prefer an upgrade.

## next@15.5.25: lost wake-up in the bundled React

| | |
| --- | --- |
| File | `patches/next@15.5.25.patch` |
| Affected | Next.js 15.5.25, which bundles React `19.2.0-canary-0bdb9206-20250818`. Releases 15.5.27 and 15.5.31 have the same code |
| Symptom | A save dialog stays on "Saving…" although the server stored the record. Any other page update can stall the same way |
| Cause | Data can finish while React is rendering. React's `pingSuspendedRoot` ignored that signal, so the update never completed |
| Upstream fix | [facebook/react#36134](https://github.com/facebook/react/pull/36134), commit `c0d218f0f3`, merged 2026-03-24 |
| Change | That one branch, in the four builds of `next/dist/compiled/react-dom` (client and profiling, development and production). Nothing else |

Left alone: `react-dom-experimental`, used only with experimental Next.js flags, which are off, and the
separate `react-dom` package, which Next.js uses in the browser only for the older Pages Router. This
application has no such pages. Enabling an experimental React feature means patching that copy too.

**Checks.** `tests/react-lost-wakeup.test.ts` runs the installed function in CI and fails if the patch is
absent, partial or reversed. `pnpm worktree save-dialogs` covers the behavior in a browser. An install
stops if the patch file is missing. Railway copies the `patches` directory before installing.

**Upgrading Next.js.** The patch is tied to 15.5.25, so any version change needs this decision:

1. Look for the fix in the new version: in
   `node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.production.js`, `pingSuspendedRoot` must
   set `workInProgressRootPingedLanes` when called during rendering.
2. If it is there, delete the patch file and its `package.json` entry, run `pnpm install`, and commit the
   lockfile. If not, recreate the patch with `pnpm patch next@<version>`.
3. Either way, `tests/react-lost-wakeup.test.ts` and `pnpm worktree save-dialogs` must pass. Keep both after
   the patch is gone.
