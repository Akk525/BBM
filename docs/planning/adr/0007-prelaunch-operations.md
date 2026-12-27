# ADR 0007 · Client addresses, first administrator, browser policy and cleanup

Status: accepted 2026-12-28, pending independent review. Refines [ADR 0002](0002-siwe-auth.md) §7 and
its deferred cleanup job. Limits of 10 per minute per address and 5 per wallet are unchanged.

## Client address

- `TRUSTED_PROXY` names the one proxy that may state a visitor's address: `none` (default) or
  `railway`. With `railway`, only `X-Real-IP` is read. `X-Forwarded-For` is never read.
- A missing, repeated or malformed value is unknown. It is never guessed from another header.
- All unknown visitors share **one** limit of 60 per minute per route. Nobody can avoid it, but a busy
  or hostile visitor can use it up for everyone. That is the safe direction, and a sign that
  `TRUSTED_PROXY` is wrong.
- IPv6 visitors are limited per /64 network, because one customer controls a whole /64.
- The trust holds only if the application is reachable solely through Railway's public address. Do not
  add another proxy or CDN in front, or a public TCP proxy to the application.

## First administrator

- One operator command, `pnpm admin:bootstrap`. No route, page or action can reach it.
- It takes a wallet address that must have a **pending access request**. Submitting one requires
  signing in with that wallet, so a mistyped or unproven address is refused.
- It locks the request, then takes the exclusive administrator-set lock, then checks again. Two runs
  at once create one administrator.
- It refuses if an active administrator exists, or if it ever succeeded before. It is not a recovery
  tool.
- Account, wallet, permission, request and audit commit together. The audit entry
  `account.administrator_bootstrapped` has no actor, because no member acted.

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
  gives no reason, reads no row, and runs at most one check every five seconds.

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
  contains a name and contact. How long to keep those is an open policy question.
