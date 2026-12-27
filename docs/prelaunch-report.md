# Pre-launch report

Status: **release candidate for independent review.** Branch `feat/operational-readiness`, 2026-12-28.
Not merged, pushed or deployed. `main` is unchanged at `ac68199`. No schema change or migration.

- **Candidate code:** `c5d0fe77bb6798b3566ee698267d1c69d4275c53`. Every check below ran on this code.
- The next commit only fills in that SHA here.

| Commit | Scope |
| --- | --- |
| `c2a3d8b`, `baa3175` | [Operational readiness](operational-readiness.md) |
| `3749495` | [Configured public origin](planning/adr/0006-canonical-public-origin.md) |
| `c5d0fe7` | The pre-launch work below |

## What was built

Rules and reasons are in [ADR 0007](planning/adr/0007-prelaunch-operations.md).

| Requirement | Result | Main files |
| --- | --- | --- |
| Rate-limit trust | `TRUSTED_PROXY` decides whether `X-Real-IP` is believed. Unknown visitors share one limit | `lib/http/client-ip.ts`, `lib/ratelimit.ts`, `lib/env.ts` |
| First administrator | `pnpm admin:bootstrap`, single use | `lib/auth/bootstrap.ts`, `lib/auth/access-request.ts`, `scripts/bootstrap-administrator.ts` |
| Security headers | Enforced policy with a nonce, plus six headers | `middleware.ts`, `lib/http/security-headers.ts`, `next.config.ts` |
| Health and readiness | `/api/health` and `/api/ready` | `lib/health.ts`, `app/api/health`, `app/api/ready` |
| Cleanup | `pnpm sweep:auth` | `lib/auth/sweep.ts`, `scripts/cron/sweep-auth.ts` |
| Loopback origins | Both work when configured | `middleware.ts`, `scripts/worktree.ts` |
| Deployment plan | Rewritten for Railway | [`deployment-readiness.md`](planning/deployment-readiness.md) |

Full list: `git diff --stat 3749495 c5d0fe7`.

## Decisions to review

- **Bootstrap needs a pending access request** for the supplied wallet. This is stricter than asked. It
  proves the person controls the wallet and prevents a typo from creating an unusable administrator.
- **Bootstrap works once, ever.** Recovery is a documented manual procedure with no tool.
- **Unknown addresses share a limit of 60 a minute** instead of 10, so a misconfigured site stays usable.
- **The audit helper now accepts no actor,** only for operator commands. `lib/workspace/audit.ts`
- **A lost database connection no longer ends the process.** `db/client.ts` had no handler for it.

## Found while testing

- With `127.0.0.1` configured, signed-out visitors were sent to `localhost`. Next.js rewrites that address
  in middleware. Each page's own guard now handles this case, and a test requires every page to have one.
- The coursework database runs PostgreSQL 18, so a new Railway database must be pinned to 16.
- The coursework site depends on a startup script that is not in this repository.

## Verification

| Check | Result |
| --- | --- |
| Routine suite | 65 files, 429 tests passed |
| Extended suite | 67 files, 440 tests passed |
| Typecheck, lint, production build | Passed. One known build warning from the `ox` dependency |
| Migration replay, schema drift, migration hashes | Passed; no changes |
| `pnpm worktree hosted-auth` | All checks passed |

New tests: `client-ip`, `bootstrap`, `sweep`, `health` and `security-headers`. Bootstrap concurrency is
tested with both runs proven to be waiting on locks. Existing tests kept their assertions; those that
set a client address now send `X-Real-IP`.

**Synthetic browser checks.** Headless Chrome used the real sign-in screen with a scripted wallet and a
throwaway key. It ran on a production build through an HTTPS proxy, and in development on `localhost`
and `127.0.0.1`. All three covered sign-in, the Secure cookie, Home, Calendar, a permission change, denying
a request, blocked page scripts, and opening the Coinbase Wallet window. There were no policy errors.

**Synthetic deployment rehearsal.** A clean copy of the code ran on a throwaway PostgreSQL 16 cluster:

- Built with placeholder settings, and migrated as `workspace_migrator`. The same command failed as
  `workspace_app`, as it should.
- Ran as `workspace_app`: request, preview, bootstrap, refused second bootstrap, administrator sign-in
  and cleanup.
- With the database stopped, health stayed 200 and readiness became 503. Both recovered without a restart.

## Limitations

- **No real wallet, Railway service or board meeting has been tested.** Opening Coinbase Wallet's window is
  not a completed sign-in. The phone-relay path was not exercised.
- Railway's documentation does not say outright that it replaces a forged `X-Real-IP`. The deployment
  plan has a check for this, to run before real use.
- The wallet limit is counted before the signature is checked, as before. Someone who knows a member's
  wallet can use up its five attempts a minute and delay their sign-in. They cannot sign in as them.
- The policy still allows inline styles.
- Firefox, Safari, screen readers and physical phones were not tested. Safari may refuse the Secure cookie
  on local HTTP.
- Denied access requests keep a name and contact with no time limit. That needs a policy decision.
