# Phase 1 Foundations — Repo scaffold and base schema

> Design doc. Unblocks [#9](https://github.com/Akk525/BUM/issues/9) (auth schema) and the
> rest of the Phase 1 implementation backlog under the [Wayfinder map](https://github.com/Akk525/BUM/issues/1).
> Constrained by [ADR 0001 — stack](../../planning/adr/0001-stack.md),
> [ADR 0002 — SIWE auth](../../planning/adr/0002-siwe-auth.md),
> [domain model](../../planning/domain-model.md), [V1 scope](../../planning/mvp.md).

## Problem

The repo is docs-only. #9 ("auth schema, migrations, env keys") is blocked by a base
Drizzle schema slice (`member` / `wallet_identity`), which is itself blocked by a project
scaffold that was never filed as an issue. The Wayfinder map expects a per-phase
backlog-writing ticket to produce these foundation issues; that has not run. This doc
defines the two foundation issues so implementation can start.

## Non-goals

- Standing up the full ADR 0001 checklist at once. Sentry, pino, Playwright + e2e job, and
  Railway config each land with the first slice that needs them.
- Any domain schema beyond identity. `team`, `project`, `task`, `meeting`, etc. are separate
  Phase 1 slices.
- Deployment. Local dev + CI only.

## Decision summary

| # | Decision | Rationale |
|---|----------|-----------|
| F1 | Two issues — **Repo scaffold** then **Base schema** — not one combined issue, and not folded into #9. | Scaffold is domain-free infra with its own acceptance; base schema is the first modeling work and multiple Phase 1 slices depend on it, not just auth. |
| F2 | Scaffold ships the **minimal runnable core** only: enough for #9–#16 to build and pass CI. | Keeps the opening PR reviewable; defers config for tooling not yet exercised. |
| F3 | Base schema ships the **`person` supertype now**, with `member` as a detail table, even though V1 has only Members. | Domain model P1's explicit intent; `Activity.actor` (in V1) and every future `Person` reference stay stable; `external_contact` is later additive with no migration. |

---

## Issue X — Repo scaffold

**Labels:** `type:infra`, `area:platform`, `complexity:M`.
**Blocks:** Issue Y and all Phase 1 implementation.
**Blocked by:** nothing.

### Scope

Minimal runnable core of [ADR 0001](../../planning/adr/0001-stack.md):

| Area | Contents |
|------|----------|
| Runtime | `pnpm` (via `packageManager`), Node 22 (`.nvmrc`), TypeScript `strict: true` |
| App | Next.js App Router + React 19; placeholder `app/page.tsx` + `app/layout.tsx` |
| Repo layout | `app/` `lib/` `db/` `scripts/` `tests/` per the ADR 0001 tree sketch |
| DB wiring | Drizzle ORM + `drizzle-kit` config; `db/schema/` (empty barrel export); `db/migrations/` directory; `db/seed.ts` stub |
| Local dev | `docker-compose.yml` with one `postgres:16` service; `.env.example` (source of truth for keys); `.env` gitignored |
| Env | `lib/env.ts` — Zod schema, parsed once at boot, fail-fast on missing/malformed. Keys in this issue: **`DATABASE_URL`** only. Auth adds `AUTH_STATE_SECRET` + `MAINNET_RPC_URL` in #9. |
| Lint / format | Biome, minimal config |
| Test | Vitest; `tests/helpers/db.ts` — connect to a real Postgres (Compose container or a dedicated test DB), truncate all tables between tests |
| CI | One GitHub Actions workflow on PR and `main`: install (pnpm cache) → `tsc --noEmit` → `biome check` → `vitest run` (Postgres service container) → `next build` |

### Deferred to a later slice

Sentry, pino structured logging, Playwright + the e2e CI job (arrives with #16),
Railway `railway.toml` + `drizzle-kit migrate` release command + staging/prod env split
(arrives with the first deploy).

### Acceptance

- Fresh clone → `docker compose up -d` + `pnpm install` + `pnpm dev` serves the placeholder
  page at `localhost:3000`.
- `pnpm drizzle-kit migrate` runs clean (no migrations yet — a no-op that proves the wiring).
- `pnpm test` passes (a trivial smoke test).
- CI is green on the opening PR.

---

## Issue Y — Base schema (identity)

**Labels:** `type:feature`, `area:platform`, `complexity:M`.
**Blocks:** [#9](https://github.com/Akk525/BUM/issues/9), and the directory / projects / meetings slices.
**Blocked by:** Issue X.

### Scope

The first real schema — identity only, per [domain model](../../planning/domain-model.md) §2.

**Enums**

- `person_kind` — `member`, `external_contact` *(value defined, unused in V1)*.
- `org_permission` — `administrator`, `leadership`, `member`.

**Tables**

| Table | Columns |
|-------|---------|
| `person` | `id` (uuid, PK), `kind` (`person_kind`), `created_at` (timestamptz, default now) |
| `member` | `person_id` (uuid, PK, FK → `person.id`), `display_name` (text), `org_permission` (`org_permission`), `archived_at` (timestamptz, nullable) |
| `wallet_identity` | `id` (uuid, PK), `member_id` (uuid, FK → `member.person_id`), `address` (text, **unique**, stored lowercased hex), `created_at` (timestamptz, default now) |

**Migration** — `drizzle-kit generate` output committed to `db/migrations/`.

**Seed** (`db/seed.ts`) — insert one `person`/`member` with `org_permission = administrator`
and a burner `wallet_identity`, for local dev and tests.

### Not in this issue

`team`, `team_membership`, `project`, `project_membership`, and every non-identity entity.
The member-directory slice owns the team tables. #13's `/settings` page renders team
memberships only once those tables exist.

### Acceptance

- `drizzle-kit generate` produces one migration; `drizzle-kit migrate` applies clean on an
  empty Postgres.
- `pnpm db:seed` inserts the admin member + wallet without error.
- A Vitest integration test (real Postgres) inserts a `person` + `member` + `wallet_identity`
  and reads them back, and the `wallet_identity.address` unique constraint rejects a
  duplicate.

---

## Effect on #9

After Issue Y merges, #9 proceeds exactly as its issue body describes — `session`,
`auth_nonce`, `access_request`, `rate_limit_window` tables plus the two env keys added to
the now-existing `lib/env.ts`. #9's "blocked by base schema slice" line resolves to Issue Y.
No other change to #9.

## Build order

```
Issue X (scaffold)  →  Issue Y (base schema)  →  #9 (auth schema)  →  #10 / #11 / #12  →  #13 / #14  →  #15 / #16
```
