# ADR 0002 — SIWE authentication flow and session mechanism

> See [ADR 0006](0006-canonical-public-origin.md) for the configured origin that sign-in checks,
> and [ADR 0007](0007-prelaunch-operations.md) for client addresses and the cleanup job.

> Status: **Accepted** — resolves [Wayfinder ticket #4](https://github.com/Akk525/BUM/issues/4).
> Supersedes: none.
> Related: [domain model](../domain-model.md) (#2), [stack ADR](0001-stack.md) (#3),
> [V1 scope](../mvp.md) (#6), authorization model (#5), provenance & activity model (#7).

ADRs are **superseded, never amended**. A later reversal of anything below is a new
`000N-*.md` file carrying `Supersedes: 0002`.

---

## Context

[ADR 0001](0001-stack.md) fixed the stack and settled several auth-adjacent decisions that
this ADR **does not reopen**:

- Server-side sessions: a 256-bit opaque ID in an `httpOnly` + `Secure` + `SameSite=Lax`
  cookie, backed by a `session` table, chosen over stateless JWT for instant revocation.
- Sliding ~30-day expiry, ~90-day absolute cap.
- CSRF posture: `SameSite=Lax` plus an `Origin`-header check on every mutation.
- `viem` server-side (native `createSiweMessage` / `verifySiweMessage`, no separate `siwe`
  dependency); `wagmi` for client wallet state.
- `app/api/*` route handlers for the SIWE nonce/verify external contract.
- A Railway `cron` service exists for periodic jobs.

What ADR 0001 explicitly deferred to this ticket: connect-wallet UX; nonce storage,
single-use, expiry, replay prevention; session refresh/revocation detail.

This ADR also carries constraints from the [domain model](../domain-model.md) and
[Wayfinder map](https://github.com/Akk525/BUM/issues/1):

- **Authentication is not authorization.** A proven `WalletIdentity` establishes *identity
  only*. Org access comes from a matching `Member`; capability comes from the three
  membership layers resolved by #5. This ADR stops at identity.
- **Unknown wallets never get silent access.** An authenticated signature with no `Member`
  record gets an access-request experience.
- **Multi-wallet is post-V1 but must not require a rebuild.** A `Member` `has many`
  `WalletIdentity` already; nothing here may assume one wallet per member.
- **Runs cheaply, small config surface, rotating student contributors.** No Redis, no
  secret manager, familiar tools.

---

## Decision

### 1. Nonce

| Aspect | Decision |
|--------|----------|
| **Storage** | A dedicated `auth_nonce` table: `nonce` (PK), `created_at`, `expires_at`, `consumed_at` (nullable), `issued_to_ip`. Not a stateless signed nonce — a table keeps replay prevention inspectable and needs no signing key; the per-row cost is irrelevant at this scale. |
| **Issue** | `GET /api/auth/nonce` mints a row and returns `{ nonce }`. Rate-limited (§7). |
| **Lifetime** | 10 minutes (`expires_at = created_at + 10m`). Matches the SIWE message `expirationTime`. |
| **Binding** | Not bound to an address — the wallet address is not reliably known when the nonce is issued (connect can follow nonce fetch). |
| **Single use** | On successful verification the nonce is consumed (`consumed_at = now`) **in the same transaction** that creates the session, *before* the session row is written. A consumed or expired nonce is rejected on read. |

### 2. SIWE message construction

| Field | Value |
|-------|-------|
| **domain** | The exact request host. `production` and `staging` are distinct domains that each bind to themselves; `localhost` for dev. |
| **uri** | The expected origin for that host. |
| **statement** | Fixed: *"Sign in to BoilerBlockchain. This request will not trigger a blockchain transaction or cost gas."* The signed-message surface is deliberately generic — no internal product naming. |
| **version** | `1`. |
| **chainId** | Set to `1`. Included for a canonical message; **not** gated on the wallet's currently-connected network — a login does not care which chain the wallet is on, and BUM never forces a network switch. |
| **nonce** | From `auth_nonce`. |
| **issuedAt** | Now. |
| **expirationTime** | `issuedAt + 10m`. |
| **notBefore**, **resources** | Unset. |

### 3. Verification — the full server-side checklist

`POST /api/auth/verify` with `{ message, signature }` runs, in order:

1. `message.domain` equals the request host exactly; `message.uri` origin equals the
   expected origin.
2. `message.version` is `'1'`.
3. `message.nonce` exists in `auth_nonce`, `consumed_at IS NULL`, not past `expires_at`.
4. `message.issuedAt` and `expirationTime` are valid for now, with **±60 s** clock-skew
   tolerance.
5. Signature verifies via `viem` `verifySiweMessage`, passed a **mainnet public client** so
   **EIP-1271 / ERC-6492** smart-contract-wallet signatures verify alongside EOA ECDSA.
6. `chainId` is present and well-formed, but its value is not checked.
7. On success: consume the nonce, then resolve identity (§4).

### 4. Identity resolution

| Case | Behaviour |
|------|-----------|
| **Address format** | Stored lowercased hex; unique index on `wallet_identity.address`; compared case-insensitively; rendered EIP-55 checksummed. |
| **Match found** | The `WalletIdentity` resolves to its `Member`. If `member.archived_at IS NOT NULL` → deny with an "access removed" message, no session. Otherwise create a session (§5). Login resolves via **any** matching `WalletIdentity`; nothing assumes one wallet per member. |
| **No match** (valid signature, no `WalletIdentity`) | Response `200 { status: "no_member" }` — **not** `401` — plus a short-lived signed state cookie (§6). No session. The client shows a screen explaining that access must be granted, offering the access-request form. |

### 5. Session lifecycle

| Aspect | Decision |
|--------|----------|
| **Table** | `session`: `id` (256-bit random), `member_id` (FK), `wallet_identity_id` (FK — which key authenticated), `created_at`, `expires_at`, `last_seen_at`, `user_agent`. No signing secret — the opaque ID is the credential. |
| **Creation** | One fresh row + `Set-Cookie` on every successful verify. No pre-auth session exists, so there is nothing to fixate. |
| **Cookie** | `httpOnly` + `Secure` + `SameSite=Lax`, host-scoped, path `/`. |
| **Sliding renewal** | On an authenticated request, if `now - last_seen_at > 24h`, set `last_seen_at = now` and `expires_at = now + 30d`. Throttling the write avoids a mutation per request. |
| **Absolute cap** | Once `created_at + 90d` passes, the session is invalid regardless of activity — full re-SIWE required. |
| **Read-time invalidation** | `getSession()` treats any row past `expires_at` or the 90-day cap as invalid immediately, independent of cleanup. This — not a sweep job — is the security boundary. |
| **Resolution site** | A shared `lib/auth/getSession()` called from server components, Server Actions, and route handlers. **Not** Next.js `middleware.ts` — ADR 0001 runs the Node runtime with plain Postgres, and DB access in middleware is awkward. `middleware.ts` does only a DB-free check: no session cookie on a protected path → redirect to `/login`. |

### 6. Access-request experience

| Aspect | Decision |
|--------|----------|
| **Entity** | `access_request`: `id`, `address` (lowercased, unique), `display_name`, `contact` (freeform — email or Discord), `message`, `status` (`pending` \| `approved` \| `denied`), `created_at`, `decided_by` (FK, nullable), `decided_at` (nullable). One pending request per address; re-submitting updates the row. |
| **State cookie** | Name `br_auth_state`, `httpOnly` + `Secure` + `SameSite=Lax`, ~15 min TTL, HMAC-signed with `AUTH_STATE_SECRET`, payload `{ address, iat }`. It authenticates **only** the access-request form POST — it can never be exchanged for a session, because a session requires a `WalletIdentity` row that does not yet exist. |
| **Alerting** | An `Activity` row (`verb: requested_access`) plus a pending-count badge on the admin nav. No email in V1. |
| **Approval** | This ADR owns the `access_request` model and a documented `approveAccessRequest()` hook that creates the `Member` + `WalletIdentity(address)` and marks the request approved. The approval **UI** (pending list, approve/deny) belongs to the V1 admin-surface slice (#6), which calls that hook. |
| **Denial** | Sets `status = denied`; the row is kept as institutional memory. |
| **Re-entry after approval** | No notification (the requester has no session and no email in V1). The path is simply "sign in again" — the next SIWE now matches the new `WalletIdentity` and yields a real session. The `no_member` screen states this. |

### 7. Abuse controls

| Aspect | Decision |
|--------|----------|
| **Rate limiting** | A Postgres fixed-window counter (`rate_limit_window` table, one upsert + count in a `lib/ratelimit` helper — no Redis, per ADR 0001). Applied to `GET /api/auth/nonce`, `POST /api/auth/verify`, and the access-request submit, keyed on **both** IP and address — roughly 10/min/IP and 5/min/address. |
| **CSRF** | Confirmed: `SameSite=Lax` + an `Origin`/`Host` check on every mutation — route handlers and Server Actions alike — via a shared wrapper, on top of Next's built-in Server Action origin check. No double-submit token. |

### 8. Session revocation triggers

| Event | Effect |
|-------|--------|
| **Logout** | Delete the `session` row (not just clear the cookie). `POST /api/auth/logout`. |
| **Log out everywhere** | Delete all of the member's `session` rows. `POST /api/auth/logout-all`, surfaced as a button on `/settings`. A full per-device session list is deferred. |
| **Member archived / deactivated by an admin** | The same admin action deletes all that member's sessions. Defence in depth: every authenticated request also re-checks `member.archived_at IS NULL` via the session→member join. |
| **`WalletIdentity` removed from a member** | Delete sessions whose `wallet_identity_id` is that wallet. |

### 9. Connect-wallet UX

A custom minimal connect dialog — Radix `Dialog` + `wagmi` `useConnect`, styled in-repo per
the design tokens (ADR 0001's "shadcn-style, owned in-repo" line). **No RainbowKit** — a
heavy themed dependency would fight the token system. Connectors: **`injected`**
(MetaMask / Rabby / Brave) **+ Coinbase Wallet**. **No WalletConnect in V1** — it needs a
third-party project ID and cloud signup for marginal benefit; revisit if mobile-only members
appear.

### 10. New environment keys

Exactly two, added to the Zod `lib/env.ts` and `.env.example`:

| Key | Purpose |
|-----|---------|
| `AUTH_STATE_SECRET` | Random 32-byte; HMAC key for the `br_auth_state` cookie (§6). |
| `MAINNET_RPC_URL` | Public client for EIP-1271 signature verification (§3). |

Session TTLs, the 90-day cap, and rate-limit thresholds are **code constants**, not env —
keeping the config surface small.

---

## External contract summary

| Route | Request | Success | Failure |
|-------|---------|---------|---------|
| `GET /api/auth/nonce` | — | `200 { nonce }` | `429` |
| `POST /api/auth/verify` | `{ message, signature }` | `204` + `Set-Cookie` session; **or** `200 { status: "no_member" }` + `Set-Cookie` `br_auth_state` | `401 { code }` where `code ∈ { bad_signature, nonce_unknown, nonce_expired, nonce_consumed, domain_mismatch, message_expired }`; `403` for an archived member; `429` |
| `POST /api/auth/logout` | — (session cookie) | `204` | — |
| `POST /api/auth/logout-all` | — (session cookie) | `204` | — |

`verify` does **not** return the member profile; the client redirects and the authenticated
page load fetches it.

---

## Consequences

**Positive**

- Replay prevention and revocation are both inspectable table state, consistent with ADR
  0001's server-side-session rationale.
- Smart-contract wallets (Safe, smart accounts) work from day one for the cost of one RPC
  URL — appropriate for a blockchain dev org.
- The identity/authorization seam is clean: sessions carry `member_id` only; #5 resolves
  capability per request against it.
- Multi-wallet is already expressible — `session.wallet_identity_id` records the key used,
  and login accepts any of a member's wallets. The later feature is additive UI.
- Two new env keys; everything else is a code constant. Small surface for rotating
  contributors.

**Negative / risks**

- The `rate_limit_window` table churns and is the one auth table that genuinely accumulates
  rows. Mitigation: an index on `expires_at`, and a bulk-delete folded into general
  maintenance-cron work (deferred fast-follow — see below).
- `auth_nonce` and expired `session` rows accrete slowly. Read-time invalidation makes this
  a hygiene concern only, not a correctness or security one; cleanup is deferred.
- The `br_auth_state` cookie is a second signed-token mechanism alongside sessions. Kept
  deliberately minimal (address + `iat`, 15 min, single narrow use) so it is not a second
  session system.
- Passing a `MAINNET_RPC_URL` public client puts a network call in the verify path for
  smart-contract wallets. EOA logins (the common case) stay purely local. A dead RPC
  degrades only smart-wallet login.

---

## Alternatives considered

| Decision | Alternative | Why not (for V1) |
|----------|-------------|------------------|
| `auth_nonce` table | Stateless HMAC-signed nonce in a cookie, no DB | Reintroduces a signing-key concern for no scale benefit at ~40 users; table state is auditable. |
| Nonce not bound to an address | Bind the nonce to the connecting address | The address is not reliably known at nonce-issue time; binding adds a failure mode without a security gain given single-use + short TTL. |
| EIP-1271 via a mainnet public client | EOA-only verification | Near-free to include, and a blockchain org will have Safe users. EOA-only was the fallback. |
| Shared `getSession()` helper | Session resolution in `middleware.ts` | ADR 0001 runs the Node runtime with plain Postgres; DB access in Next middleware is edge-flavoured and awkward. |
| Custom Radix connect dialog | RainbowKit | A heavy themed dependency fighting the design-token system; the map calls for restrained, in-repo components. |
| `injected` + Coinbase connectors | Add WalletConnect | Needs a third-party project ID and cloud signup for marginal V1 benefit. |
| `br_auth_state` cookie for the unknown-wallet path | Mint a real "pending" session | A session implies a `Member`; a pending session blurs the identity/authorization line the whole design depends on. |
| Read-time invalidation as the boundary; sweep deferred | A V1 cron sweep of expired sessions/nonces | The sweep is bloat control, not security. Read-time checks already reject stale rows. |
| `logout-all` button only | A full per-device session list in V1 | The list is a nice-to-have; the single button covers the security need at V1 scope. |

---

## Explicitly deferred (not decided here)

| Topic | Owner |
|-------|-------|
| Capability resolution and server-side enforcement from `Organization` / `Team` / `Project` membership | #5 |
| The access-request **approval UI** (pending list, approve/deny buttons) — this ADR provides the model and the `approveAccessRequest()` hook | V1 admin-surface slice (#6) |
| Per-device session list / named-device management | post-V1 |
| Multi-wallet management UI (add / remove / relabel wallets on `/settings`) | post-V1 feature |
| Auth table cleanup job (`sweep-auth`: expired sessions/nonces, stale `rate_limit_window`) | deferred fast-follow, bundled with general maintenance-cron work |
| Email / external "you've been approved" notification | later phase (no email in V1) |
