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

## Verification of the first commit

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

## Hosted sign-in correction

Added after the first review. [ADR 0006](planning/adr/0006-canonical-public-origin.md) has the rules.

- **Cause:** sign-in compared the signed address with `request.url`, which is `localhost` behind a
  proxy. The signed-out, access-request and vertical-access redirects had the same fault.
- **Change:** a required, validated `APP_ORIGIN` now decides all of them, and every same-origin check.
  The server will not start without a valid one. Nonce, signature, replay, archival, session and
  cookie code is unchanged.
- **Setup impact:** every environment needs `APP_ORIGIN`. The coursework deployment needs it before it
  ever receives this branch. Local
  commands use `localhost` unless `APP_ORIGIN` names `127.0.0.1`; only the configured one is accepted.

| Check | Result |
| --- | --- |
| Routine suite | 60 files, 380 tests passed |
| Extended suite | 62 files, 391 tests passed |
| Typecheck, lint, production build | Pass. The build warns about a dependency (`ox`), not this code |
| Schema drift, replay, migration hashes | No changes; replay passed; hashes unchanged |
| `pnpm worktree hosted-auth`: production build, HTTPS proxy, synthetic signatures | All checks passed |
| Headless Chrome through an HTTPS proxy, and on local development | Sign-in, Secure cookie, Home, Calendar, permission change and request denial passed |

The first extended run had seven failures. Their fixtures used addresses other than the configured
one. Only those addresses changed, not the assertions. One more fixture passed for the wrong reason,
because its request was now refused early. It was corrected too and still passes.

The pre-launch work that followed is in the [pre-launch report](prelaunch-report.md).

## Not verified

- A real wallet in a browser, a real hosted deployment, and a real board meeting. None has been run.
- Screen readers, other browsers and physical mobile devices.
- Project-lead and vertical-lead roles in the browser. Automated tests cover them.
