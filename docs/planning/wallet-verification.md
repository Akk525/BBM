# Real-wallet verification

Status: **not run.** The automated part passes. The browser part needs a person with a wallet.

Use the local synthetic database only. Never enter a private key or seed phrase anywhere in this
process, and never share one with an agent. Signing in costs no gas and sends no transaction.

## Automated coverage

`tests/wallet-journey.test.ts` signs a real SIWE message with a key generated for that run and
covers a wrong signature, an unknown wallet, request, approval, sign-in, session expiry, permission
changes, logout, archival and refused return. It verifies the signature locally, so it does not
cover a wallet extension, browser cookies, or the network check used for smart-contract wallets.

## Before you start

- [ ] Two **test-only** wallet accounts with no funds: **A** (applicant) and **B** (unknown wallet).
- [ ] Browser profile 1 with the wallet extension. Browser profile 2 for the administrator.
- [ ] From `BUM-claude-slice-04`: `pnpm worktree:db start`, then `pnpm worktree dev`.
- [ ] Use `http://localhost:3004` in both profiles. `127.0.0.1` is refused unless `APP_ORIGIN` names it.
- [ ] In profile 2, choose **Continue as local admin**, and keep that session open. Local admin
  sign-in picks any administrator, so signing in again after step 6 may pick a different one.

## Steps

**You** means a wallet action only you can do. Either person can do the rest.

| # | Who | Do | Expect | Result |
| --- | --- | --- | --- | --- |
| 1 | You | Profile 1: connect A, then **reject** the signature | A clear message, still signed out | Not run |
| 2 | You | Connect A and sign | "This wallet is not linked to a member yet", not the workspace | Not run |
| 3 | You | Submit the request | Confirmation. Opening `/` still leads to sign-in | Not run |
| 4 | Admin | Home → access requests → approve A | A leaves the list | Not run |
| 5 | You | Sign in with A | Workspace opens. No Admin in the sidebar | Not run |
| 6 | Admin | Admin → Access → A → Administrator | Saved | Not run |
| 7 | You | Reload | Admin appears without signing in again | Not run |
| 8 | Admin | Set A back to Member | Saved | Not run |
| 9 | You | Without reloading, use an Admin control | Refused. After reload, Admin is gone | Not run |
| 10 | You | Quit and reopen the browser | Still signed in | Not run |
| 11 | You | Switch the wallet to B | "Wallet changed" blocks changes | Not run |
| 12 | You | Switch back to A, then sign out in Settings | Sign-in page. Back does not reveal data | Not run |
| 13 | You | Sign in with A again | Workspace opens | Not run |
| 14 | Admin | People → A → Archive account | Saved | Not run |
| 15 | You | Reload | Signed out | Not run |
| 16 | You | Sign in with A | "Your BoilerBlockchain access has been removed." | Not run |

A signature from a throwaway key worked in Chrome on `http://localhost:3004` on 2026-12-27, and the
Secure session cookie was stored. `http://127.0.0.1:3004` is refused unless configured. If another browser returns to sign-in after step 5, check
whether it stored the `br_session` cookie.

## Record

Date, browser and version, wallet and version, commit, and each result. Mark a step passed only when
it was seen. A hosted HTTPS deployment needs its own run.

Repeat every step at the exact `APP_ORIGIN` address.

**Synthetic hosted check:** `pnpm worktree hosted-auth` signs in to the production build through a local
HTTPS proxy, using throwaway keys. It passed on 2026-12-27, and so did a headless Chrome run through a
similar proxy. Neither used a wallet, so they do not complete any step above.
