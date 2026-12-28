# Pre-launch report

Status: **accepted 2026-12-28 for synthetic-only hosted QA** ([closeout](operational-readiness-closeout.md)),
by the session that wrote it, not a separate reviewer. Branch
`feat/operational-readiness`, 2026-12-28. Not merged, pushed or deployed. `main` is unchanged at `ac68199`.
No schema change or migration.

- **Candidate code:** `1a6ec774613bfb66df0c260264a6fd6698c324bb`. Every check below ran on this code.
- The next commit only fills in that SHA here.

| Commit | Scope |
| --- | --- |
| `c2a3d8b`, `baa3175` | [Operational readiness](operational-readiness.md) |
| `3749495` | [Configured public origin](planning/adr/0006-canonical-public-origin.md) |
| `c5d0fe7` | Client addresses, bootstrap, headers, health, cleanup ([ADR 0007](planning/adr/0007-prelaunch-operations.md)) |
| The candidate | Corrections after independent review rejected `c5d0fe7` |

## Corrections

| Problem | Root cause | Correction |
| --- | --- | --- |
| Sign-in could send someone to another site | The check looked for `//`, but browsers also read `/\host` and `/<tab>/host` that way | The server parses the address as a browser does and allows only our own origin. One function decides: `signInDestination` |
| A silent database stopped sign-in until a restart | The readiness answer timed out, but its query kept a pooled connection. No wait in the pool had a limit | Readiness uses its own connection, one at a time, destroyed on timeout. Every pool wait has a limit |
| An approved request could return to pending | The wallet was checked before waiting for the approval to finish | The submission writes first, then checks. A refused one rolls back completely |
| Home and Calendar links to vertical-only tasks showed no task | The link left out `tab=board` | Fixed in the one shared link function, `taskHref` |
| Bootstrap could be used again | It relied on one audit row that the application's database role could delete | It also refuses if any administrator account exists, even archived. The role loses `UPDATE` and `DELETE` on the audit |

**No schema change was needed** for bootstrap: a database privilege and an existing record were enough.

Found while correcting these, and fixed:

- A connection lost during a transaction could end the whole process.
- Drizzle never returns a connection whose `BEGIN` fails, so each one cost a pool slot for good.
- A vertical-only task opened by someone who cannot create vertical tasks showed another project's name.

The redirect problem is also on `main`, and is fixed there only when this branch is merged.

## Decisions to review

- **New limits on database waits:** 5 seconds to get a connection, 10 per statement, 10 for an idle
  transaction, 15 for a silent connection. A request waiting over 10 seconds for a lock now fails and
  rolls back. Migrations are not limited.
- **The audit is append-only for the application.** This is a deployment step, repeated after every
  restore. The plan has the command and a check.
- **Bootstrap is "once per database".** An owner editing the database, or a backup from before bootstrap,
  can still undo it.
- **Accepted for the controlled pilot:** someone who knows a wallet address can delay its owner's sign-in.
- **Policy adopted, not built:** delete denied access requests after 90 days.
- **Railway is temporary QA only.** Production host, ownership, domain and costs are undecided. The
  [deployment plan](planning/deployment-readiness.md) now separates local, QA and production.

## Changed files

| Area | Files |
| --- | --- |
| Redirects | `lib/http/origin.ts`, `app/login/page.tsx`, `app/login/login-experience.tsx` |
| Database and readiness | `db/pool.ts` (new), `db/client.ts`, `lib/health.ts` |
| Access requests, bootstrap | `lib/auth/access-request.ts`, `lib/auth/bootstrap.ts` |
| Task links | `lib/workspace/presentation.ts`, `app/teams/[teamId]/team-board.tsx` |
| New tests | `tests/sign-in-destination.test.ts`, `tests/db-outage.test.ts`, `tests/review-readiness.test.ts`, `tests/helpers/db-link.ts` |
| Extended tests | `tests/bootstrap.test.ts`, `tests/health.test.ts`, `tests/task-consistency.test.ts` |
| Documents | This report, deployment plan, status, ADR 0006, ADR 0007 |

## Verification

Run one at a time, on synthetic data. Regression tests for the five corrections were seen failing first.

| Check | Result |
| --- | --- |
| Routine suite | 68 files, 500 passed, 0 skipped |
| Extended Cycle 01 suite | 70 files, 511 passed, 0 skipped |
| Typecheck, lint, production build | Passed. One known build warning from the `ox` dependency |
| Migration replay, hashes, schema drift | Passed. 14 migrations, 39 tables, no changes |
| HTTPS proxy check, `pnpm worktree hosted-auth` | 32 of 32 passed |

**The two skipped tests.** They check a named worktree's own database protections, so they skip anywhere
else, including the review's checkout. Both ran and passed here, in the `claude` worktree.

**New regression tests** cover 45 redirect cases; a real database link that goes silent, refuses or is cut;
and lock contention, where every contender is proven to be waiting first. The contention tests include
the review's own checks for approvals, administrators, sign-in limits and cleanup.

**Rehearsal.** A clean copy of the same code ran as a production build behind HTTPS, on a separate
PostgreSQL 16 cluster with the planned roles:

| Check | Result |
| --- | --- |
| Review probes: permissions and contention | 44 passed |
| Review probes: bootstrap | 14 passed |
| Review probes: limits, cleanup, readiness | 15 passed |
| Review probes: HTTP | 43 passed |
| Review probes: visibility by persona | 12 passed |
| Restricted role | Could not migrate, change the schema, or change or delete audit entries |
| Backup and restore | 39 tables identical; the audit restriction survived |
| 56-second silent outage with readiness and sign-in traffic | Health stayed 200, readiness 503. No connection left open. Everything worked at once afterwards, without a restart |
| Chrome: sign-in and redirects | 8 passed |
| Chrome: administration and task links | 16 passed |
| Chrome: 17 pages for each of six persona and screen combinations | No errors, leaks or overflow |

Changes made to the review's probes, all in the copy:

- Bootstrap: its setup created an archived administrator, which is now refused on purpose.
- HTTP: it had used up its own sign-in limit before one check.
- Personas: it opened the vertical without `tab=board`, and expected the old link.
- Chrome: background tabs get no frames, so some pages were read while still loading. **The review's
  earlier page tour had this weakness too.** Pages are now kept visible and must finish loading.

## Limitations

- **No real wallet, Railway service or board meeting has been tested.** Opening Coinbase Wallet's window
  is not a completed sign-in.
- The outage was simulated on one computer. A real host may fail differently.
- During an outage, requests wait up to 5 seconds for a connection before failing.
- The project name fix has a browser check but no automated test in the suite.
- Inline styles are still allowed. Static files carry no HSTS or CSP header.
- Firefox, Safari, screen readers and physical phones were not tested.

## Gates outside this repository

None is verified. The [deployment plan](planning/deployment-readiness.md#still-to-verify-outside-this-repository)
has the steps.

- [ ] Railway replaces a forged `X-Real-IP`. **Local proxy tests cannot show this**
- [ ] PostgreSQL 16 and `btree_gist` on the real database
- [ ] The audit restriction, after migration and after a restore
- [ ] Backup, restore and rollback on the real host
- [ ] Real wallets in real browsers
- [ ] Production host, ownership, domain and budget chosen
