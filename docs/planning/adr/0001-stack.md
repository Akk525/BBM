# ADR 0001 — Technical stack, data layer, and hosting

> Status: **Accepted** — resolves [Wayfinder ticket #3](https://github.com/Akk525/BUM/issues/3).
> Supersedes: none.
> Related: [domain model](../domain-model.md) (#2), SIWE auth flow (#4), authorization model (#5),
> V1 scope (#6), provenance & activity model (#7).

ADRs are **superseded, never amended**. A later reversal of anything below is a new
`000N-*.md` file carrying `Supersedes: 0001`.

---

## Context

BUM is a greenfield internal operating system for BoilerBlockchain, a Purdue student
organization. The repo currently contains only the conceptual [domain model](../domain-model.md).
This ADR fixes the stack so implementation issues can be written against it.

Constraints carried from the project brief and the [Wayfinder map](https://github.com/Akk525/BUM/issues/1):

- **Runs cheaply for a student org.** No paid per-seat SaaS assumptions. Total infra cost
  should sit in the low single-digit dollars per month.
- **TypeScript web stack** unless repo inspection says otherwise. (Repo is empty — nothing
  overrides this.)
- **AI is strictly optional.** No dependency on an LLM provider anywhere in the core.
  Nothing here provisions AI infrastructure.
- **Authentication is not authorization.** Wallet ownership (SIWE) establishes identity;
  org access and capability are granted separately (#4, #5).
- **Single-tenant.** BoilerBlockchain is the application, not a row.
- **Parallel-safe contribution.** Solo resolution now, but the implementation backlog must be
  pickable by several contributors at once, most of them rotating students. Favour familiar
  tools and a small configuration surface over marginal power.
- **UI is dark, dense, operational, keyboard-first**, with a specified design-token palette.

The domain model leans on three patterns the data layer must serve well: a polymorphic
`Link` table, an append-only `SourceReference` provenance edge, an append-only `Activity`
history — plus many **access-filtered read-models** (`My Work`, `Inbox`, `Needs Attention`)
that are deterministic queries over indexed typed fields.

---

## Decision

| Area | Decision |
|------|----------|
| **Language** | TypeScript, `strict: true`. Node.js **22 LTS**. |
| **Framework** | **Next.js (App Router)** + React 19, as a single full-stack app. React Server Components for reads; **Server Actions** for in-app mutations; **route handlers** (`app/api/*`) for anything with an external contract (SIWE nonce/verify, future webhooks, non-browser clients). No tRPC — a single app with Server Actions plus typed queries is already end-to-end typed. **Zod** schemas validate both paths. Deployed as a Node server (`next start`), **not** the edge runtime. |
| **Database** | **Plain PostgreSQL 16+**, managed instance. **Not** Supabase — its auth (SIWE is custom), storage (`Document` is a URL, nothing is hosted), realtime, and RLS (would fight the app-layer capability model in #5) are all unused weight. |
| **ORM / migrations** | **Drizzle ORM** + **drizzle-kit**. SQL-transparent and light, which suits the polymorphic `Link` / `SourceReference` / `Activity` refs and the hand-tuned access-filtered read-models better than a heavier abstraction. Migrations are **generated SQL files, committed to the repo** (`drizzle-kit generate`), never `push` against a shared database. |
| **Session mechanism** | **Server-side sessions.** A 256-bit random opaque ID in an `httpOnly` + `Secure` + `SameSite=Lax` cookie. A `session` table (`id`, `member_id`, `created_at`, `expires_at`, `last_seen_at`, `user_agent`). Sliding ~30-day expiry, ~90-day absolute cap. The session carries **identity only**; capabilities resolve per-request (#5). Chosen over a stateless JWT for **instant revocation** — a departed member or a permission change takes effect on the next request without a blocklist that would reintroduce the database hit anyway. At this org size the per-request lookup is free. CSRF posture: `SameSite=Lax` plus an `Origin`-header check on every mutation. Full nonce/replay/refresh mechanics are #4's. |
| **Ethereum / SIWE libraries** | **`viem`** server-side (native `createSiweMessage` / `verifySiweMessage` — no separate `siwe` dependency). **`wagmi`** for client wallet state. The connect-wallet UX (RainbowKit vs. a minimal custom button) is deferred to #4. |
| **Styling / primitives** | **Tailwind v4**, design tokens mapped into `@theme` CSS variables. **Radix UI** unstyled primitives for accessible menus, dialogs, popovers, and the keyboard-accessible alternative to drag-and-drop. Component code copied in **shadcn/ui**-style and owned in-repo, restyled to the BoilerBlockchain look. This feeds — and does not pre-empt — the map's "Design tokens & system" ticket. |
| **Background jobs** | **Railway cron services** running small `tsx scripts/cron/*.ts` entrypoints for the few periodic needs (expired-session sweep, follow-up digest, project-staleness). **No Redis, no BullMQ.** **pg-boss** (Postgres-backed queue) is reserved for the first genuine async one-off need (communications ingestion, AI extraction — both later phases). Rule: job logic lives in `lib/` functions callable from **both** a request and a cron entrypoint, so moving a job onto a queue later is a wiring change, not a rewrite. |
| **Hosting** | **Railway.** One project, three services: `web` (`next start`), `postgres` (managed), `cron` (scheduled). No always-on worker service until pg-boss arrives. Usage-based, single bill, no serverless constraints to fight when async work grows. |
| **Environments** | Railway **`production`** + **`staging`**. Migrations apply on deploy as a **release command** (`drizzle-kit migrate`) that runs before the app boots. |
| **Local dev** | **Docker Compose** with one `postgres:16` service. `docker compose up` + `pnpm dev`. A committed **seed script** for local data; a committed **`.env.example`** documenting every key. |
| **Testing tools** | **Vitest** for unit/integration, **Playwright** for e2e (SIWE flow, keyboard navigation). Integration tests run against a **real Postgres** (Compose container or a dedicated test database) — the polymorphic edges and access filters are precisely what must be exercised for real, so the database is never mocked. *Coverage targets and what-is-tested-where belong to the map's testing-strategy ticket, not here.* |
| **CI** | **GitHub Actions**, one workflow on PR and `main`: install (pnpm cache) → `tsc --noEmit` → lint → `vitest run` (Postgres service container) → `next build` → Playwright smoke (separate job, non-blocking until stable). |
| **Lint / format** | **Biome** — one fast binary, minimal configuration for a rotating contributor base. (ESLint flat config + Prettier is the fallback if plugin access, e.g. `eslint-plugin-security` or Next's rules, later proves necessary.) |
| **Config / secrets** | Environment variables only; no secrets manager. A **Zod-validated `lib/env.ts`** parsed once at boot, fail-fast on a missing or malformed key. Secrets live in **Railway variables** per environment; local `.env` is gitignored; `.env.example` is the source of truth for the key list. |
| **Observability** | **pino** structured logging + **Sentry** free tier (server and client error tracking). No APM or metrics dashboards in V1. |
| **Package manager** | **pnpm**. |
| **Repo layout** | **Single package**, no monorepo. Split only when a second deployable actually exists. |

### Repo tree (sketch — expanded later in `architecture-overview.md`)

```
app/          Next.js App Router — routes, layouts, Server Actions, app/api/* handlers
lib/          domain logic, queries, policy hooks (#5), job functions, env.ts
db/           Drizzle schema, generated migrations, seed script
scripts/      cron entrypoints (scripts/cron/*.ts), one-off maintenance scripts
tests/        Vitest integration/unit; Playwright e2e under tests/e2e
```

---

## Consequences

**Positive**

- One deployable, one language, one database. A new contributor clones, runs
  `docker compose up` + `pnpm dev`, and is productive.
- Server-side sessions make #4 and #5 simpler: revocation and permission changes are a
  row write, not a token-lifecycle problem.
- Drizzle keeps the generated SQL readable, which helps contributors learning the domain
  model see exactly what a query does.
- No Redis, no queue broker, no serverless cold-start or connection-pooling workarounds in
  V1. Infra is `web` + `postgres` + `cron`.
- Cost is a single Railway bill in the low single-digit dollars per month; no per-seat SaaS.

**Negative / risks**

- **Drizzle ergonomics for polymorphic refs are unproven here.** `Link`, `SourceReference`,
  and `Activity` all store `(*_type, *_id)` pairs with no FK. If querying and typing these
  proves painful during schema bootstrap, **revisit the ORM before the schema grows large** —
  cheap to reverse then, expensive later. This is the one decision flagged for early
  re-evaluation.
- Server-side sessions add a database read per authenticated request. Accepted:
  trivial at this org's scale, and it buys instant revocation.
- Railway is a single vendor and a single point of billing failure. Mitigation: nothing here
  is Railway-specific except the cron service definitions and the release command; the app is
  a standard Node + Postgres deployment that moves to Fly.io, Render, or a VPS with a config
  change, not a rewrite.
- Biome's plugin ecosystem is smaller than ESLint's; security-lint rules may later require a
  switch. Low cost to do so.
- `next start` on a single Railway service has no horizontal scaling story. Out of scope for
  an org of this size; revisit only if it ever becomes a real constraint.

---

## Alternatives considered

| Decision | Alternative | Why not (for V1) |
|----------|-------------|------------------|
| Next.js full-stack | Vite SPA + separate Hono/Express API | Doubles the deploy and ops surface for no V1 benefit; loses SSR, which suits the dense operational UI. |
| Next.js | Remix / React Router 7, SvelteKit | Smaller contributor familiarity at a student org; Next is what the brief assumed and what most incoming members have touched. |
| Railway | Vercel + Neon | Both have $0 tiers, but Vercel is serverless — awkward for persistent Postgres connections and background workers — and adds a second vendor. Fallback if a strict $0 budget is later imposed. |
| Railway | Fly.io / Render / bare VPS | Viable and cheap, but more setup for the same result; Railway's managed Postgres + cron + single project is the least operational overhead. Kept as the migration target. |
| Plain Postgres | Supabase | Bundled auth/storage/realtime/RLS are all unused; RLS specifically would fight the app-layer capability model in #5. |
| Drizzle | Prisma | Gentler onboarding and better DX, but heavier, and polymorphic `*_ref` columns are clumsy in its model. Named as the fallback if Drizzle's polymorphic ergonomics disappoint. |
| Drizzle | Kysely | Query builder only — more hand-written boilerplate for schema and migrations without a compensating V1 benefit. |
| Server-side sessions | Stateless JWT cookie | No instant revocation without a blocklist, and a blocklist reintroduces the per-request database read this was meant to avoid. |
| Server Actions + route handlers | tRPC | Earns its place only with a separate client and server; a single app is already end-to-end typed via Server Actions and typed queries. |
| Railway cron + pg-boss-later | BullMQ / Redis now | Provisions a broker and an always-on worker for jobs V1 doesn't have. pg-boss reuses Postgres when the need is real. |
| Single package | pnpm/Turbo monorepo | No second deployable exists. Splitting now is structure without payoff. |
| Biome | ESLint flat config + Prettier | Larger configuration surface and two tools where one suffices for a rotating contributor base. Fallback if plugin access is needed. |

---

## Explicitly deferred (not decided here)

| Topic | Owner |
|-------|-------|
| Connect-wallet UX; SIWE nonce storage, single-use, expiry, replay prevention; session refresh/revocation detail | #4 |
| Capability resolution and server-side enforcement (`Organization` / `Team` / `Project` membership → permission) | #5 |
| V1 feature boundary and first migrated workflow | #6 |
| `Issue.key` generation scheme, status-transition rules, board interactions | dev-workspace implementation ticket |
| Testing strategy — coverage targets, unit/integration/e2e split per phase | map testing-strategy ticket |
| Design-token set, primitives inventory, status-colour treatment | map "Design tokens & system" ticket |
| Communications ingestion and AI-provider abstraction infrastructure | later phases |
