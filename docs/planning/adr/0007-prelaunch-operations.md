# ADR 0007 · Client addresses, first administrator, browser policy and cleanup

Status: accepted 2026-12-28, corrected the same day after independent review. Refines [ADR 0002](0002-siwe-auth.md) §7 and
its deferred cleanup job. Limits of 10 per minute per address and 5 per wallet are unchanged.

## Client address

- `TRUSTED_PROXY` names the one proxy that may state a visitor's address: `none` (default) or
  `railway`. With `railway`, only `X-Real-IP` is read. `X-Forwarded-For` is never read.
- A missing, repeated or malformed value is unknown. It is never guessed from another header.
- All unknown visitors share **one** limit of 60 per minute per route. Nobody can avoid it, but a busy
  or hostile visitor can use it up for everyone. That is the safe direction, and a sign that
  `TRUSTED_PROXY` is wrong.
- IPv6 visitors are limited per /64 network, because one customer controls a whole /64.
- The trust holds only if the application is reachable solely through that proxy's public address. Do
  not add another proxy or CDN in front, or a public TCP proxy to the application.
- That Railway replaces a forged value is **unverified**. It is a deployment check, not something local
  tests can show. Railway is the temporary QA host; another host may need another value here.
- **Accepted for the controlled pilot:** anyone who knows a wallet address can use up its five attempts
  a minute and delay its owner's sign-in. They gain no access.

## First administrator

- One operator command, `pnpm admin:bootstrap`. No route, page or action can reach it.
- It takes a wallet address that must have a **pending access request**. Submitting one requires
  signing in with that wallet, so a mistyped or unproven address is refused.
- It locks the request, then takes the exclusive administrator-set lock, then checks again. Two runs
  at once create one administrator.
- It works once per database and is not a recovery tool. It refuses if any administrator account
  exists, even archived, or if the audit records an earlier use. The application never deletes either.
- The runtime database role may only read and add audit entries. A privilege was enough, so no new
  table or column was added. A database owner, or a backup from before bootstrap, can still undo this.
- Account, wallet, permission, request and audit commit together. The audit entry
  `account.administrator_bootstrapped` has no actor, because no member acted.

## Access request decisions

A new submission writes first, which waits for any decision in progress, and then checks whether the
wallet has an account. An approval therefore stays approved. A denied applicant can still ask again.

## Browser security

| Header | Value | Why |
| --- | --- | --- |
| Content-Security-Policy | **Enforced**, new nonce per response | Blocks injected scripts, framing, plugins and foreign form targets |
| Strict-Transport-Security | One year, this host only | Hosted HTTPS only. No subdomains or preload while the domain is undecided |
| X-Frame-Options | `DENY` | Older browsers |
| X-Content-Type-Options | `nosniff` | |
| Referrer-Policy | `same-origin` | Record IDs never reach other sites |
| Cross-Origin-Opener-Policy | `same-origin-allow-popups` | Coinbase Wallet's window must be able to reply |
| Permissions-Policy | No camera, microphone or location | Unused |

- **Inline styles stay allowed.** Radix dialogs and Coinbase Wallet add them while running.
- `strict-dynamic` lets a script we trust load others. A compromised dependency is not contained.
- The only outside connection allowed is Coinbase Wallet's relay, `www.walletlink.org`.
- Development adds only `unsafe-eval` and the reload socket.

## Health

- `/api/health` says the process answers. It ignores the database, so an outage cannot cause restarts.
- `/api/ready` returns 200 or 503 after checking the connection, the schema and the read grant. It
  gives no reason and reads no row.
- Each check opens its own connection and closes it before answering. After two seconds the connection
  is destroyed. PostgreSQL cancels a blocked check after 1.5 seconds. Only one check runs at a time, and
  its answer is reused for five seconds. It cannot use up the application's connections.

## Database waits

A silent network failure closes nothing, so without limits each waiting request keeps its connection
for good. The pool in `db/pool.ts` limits every wait:

| Wait | Limit | Ended by |
| --- | --- | --- |
| Opening or waiting for a connection | 5 seconds | The application |
| One statement, including waiting for a lock | 10 seconds | PostgreSQL, which also frees its locks |
| A transaction doing nothing | 10 seconds | PostgreSQL |
| A connection with no traffic | 15 seconds | The application |

The last is longest, so a working database always answers first. Migrations use their own connection and
have no limits. If a commit's answer is lost, its outcome is unknown, as with any lost connection.

## Cleanup

`pnpm sweep:auth` deletes only rows that sign-in already rejects:

| Table | Deleted | Reason |
| --- | --- | --- |
| `session` | At expiry: 30 days idle or 90 days old | Rejected on read since ADR 0002 |
| `auth_nonce` | 24 hours after expiry | Kept a day to investigate sign-in problems. Holds an address |
| `rate_limit_window` | 1 hour after expiry | Counts restart each minute |

- Each batch of up to 500 rows is its own transaction, with at most 40 batches per table per run.
  Locked rows are skipped. Stopping midway is safe.
- No other table is touched. **Access requests are kept whatever their status**, and a denied one
  contains a name and contact. The adopted policy is 90 days after denial. It is **not implemented**; the
  [requirements](../deployment-readiness.md#access-request-retention) are written down.
