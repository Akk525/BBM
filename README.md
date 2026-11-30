# BoilerBlockchain Workspace

Club workspace built with Next.js, TypeScript, PostgreSQL 16, and Drizzle ORM.

For the **CS348 Stage 2 submission due November 11, 2026**, start here:

- [Requirements and scope](docs/cs348-stage2-requirements.md)
- [Submission checklist and verification evidence](docs/stage2-submission-checklist.md)
- [9:30 recording script, clicks, and code bookmarks](docs/stage2-recording-script.md)
- [Isolated local database setup and SQL explanation](docs/cs348-stage2.md)

Use Node 24 and pnpm 9.15.0. Follow the isolated setup guide before running:

```sh
pnpm stage2:setup
pnpm stage2:test
pnpm typecheck
pnpm lint
pnpm stage2:build
# Run dev after the build finishes; they share .next.
pnpm stage2:dev --hostname 127.0.0.1 --port 3000
```

Open **http://localhost:3000/login** and choose **Continue as local admin** for
the synthetic demo. The `stage2:*` commands use fixed, marked, loopback-only
databases. Plain `pnpm test` requires the explicit guarded test configuration;
see the setup guide. Development login is disabled in production.

| Directory | Contents |
| --- | --- |
| `app/` | Pages, UI, and HTTP routes |
| `lib/` | Database-backed services, authentication, authorization |
| `db/schema/`, `db/migrations/` | Complete relational schema and committed migrations |
| `scripts/` | Local database setup and synthetic fixtures |
| `tests/` | Existing Vitest and PostgreSQL integration tests |
| `docs/` | [Submission materials, planning, and design history](docs/README.md) |

Generated builds, dependency caches, browser logs, and local environment files
are ignored. Curated design screenshots and migrations are intentional project
artifacts. Keep `.env.example` free of real credentials.

See the [local feature worktree guide](docs/local-worktrees.md) for isolated
parallel development and verification.

## AI Usage

OpenAI Codex assisted with implementation, tests, local browser/SQL verification,
submission documentation, and repository organization. See the detailed
[AI Usage disclosure](docs/cs348-stage2.md#ai-usage), including verification
methods and the student review still required before submission.
