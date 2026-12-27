# Operational readiness slice

Branch `feat/operational-readiness`, from `main` at `ac68199`. Not merged, pushed or deployed. No
schema change or migration.

## What changed

- **Organization permissions.** Administrators change them from Admin › Access, with an explicit
  confirmation. Rules and locking are in [ADR 0005](planning/adr/0005-permission-administration.md).
- **Access requests.** Admin › Access requests lists pending requests with approve and deny. The
  approval service already existed, but nothing in the application called it. Home links to it.
- **Revocation races.** CRM, event, document and vertical writes now lock the actor's member row.
  Access-request decisions re-check authority at commit.
- **Task coverage.** Home and Calendar used a project-only query, so vertical-only tasks were
  missing. Both now use the canonical reader in `lib/tasks/service.ts`. The `assigned` option of
  `listTasks` was removed. Visibility rules did not change.
- **Planning documents.** Added [status](planning/status.md),
  [wallet verification](planning/wallet-verification.md) and the
  [board meeting pilot](planning/board-meeting-pilot.md), and corrected outdated ones.

## Verification

| Check | Result |
| --- | --- |
| Baseline at `ac68199` | 56 files, 318 tests passed |
| Full suite with extended acceptance | 61 files, 347 tests passed |
| Typecheck, lint, production build | Pass. One typecheck run failed while a build was rewriting `.next/types`; it passed when run alone |
| Schema drift and fresh replay | No changes; 14 migrations, 39 tables |
| Migration files, snapshots and journal | Hashes unchanged |

New tests: `org-permission` (roles, stale input, last administrator, rollback, live sessions, and
demotion against each affected write with the lock wait proved), `task-consistency` (Home, My Work,
Calendar, vertical boards and project tasks across roles) and `wallet-journey` (real signatures).

**Browser.** Headless Chrome with a throwaway profile, because the Chrome extension was not
connected. Synthetic administrator, leadership, member and Operations lead sessions; desktop dark,
and light at desktop and 390 px. Covered role visibility, the confirmation, keyboard submission,
Escape and focus return, the stale-value error, approve, deny and self-demotion. No console errors.
Two layout defects were found and fixed: an oversized checkbox and touching buttons. The synthetic
rows were removed.

## Found, not fixed

- **Hosted wallet sign-in fails.** See [wallet verification](planning/wallet-verification.md#record).
  The fix changes an authentication check, so it needs its own approval.

## Not verified

- A real wallet in a browser, and a real board meeting. Both are marked **not run**.
- Screen readers, other browsers and physical mobile devices.
- Project-lead and vertical-lead roles in the browser. Automated tests cover them.
