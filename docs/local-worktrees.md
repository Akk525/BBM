# Local feature worktrees

| Profile | Directory | Branch | Next.js | PostgreSQL |
| --- | --- | --- | --- | --- |
| Codex | `~/Projects/BUM-codex-slice-03` | `feat/slice-03-project-execution` | `127.0.0.1:3003` | `127.0.0.1:55484` |
| Claude | `~/Projects/BUM-claude-slice-04` | `feat/slice-04-board-meetings` | `127.0.0.1:3004` | `127.0.0.1:55485` |
| Integration | `~/Projects/BUM-integration-cycle-01` | `integration/cycle-01` | `127.0.0.1:3005` | `127.0.0.1:55486` |

The launcher selects the profile from the checkout directory name. Preserve the
listed names. Each profile owns its own PostgreSQL 16 cluster with independently
credentialed `bum_stage2_demo` and `bum_stage2_test` databases. The existing
coursework checkout retains the [Stage 2 commands](cs348-stage2.md) and port
`55483`. Run feature commands only from the assigned checkout.

Install Node 24, pnpm 9.15.0, and local PostgreSQL 16. Provision once from each
worktree after checking its PostgreSQL port is free:

```sh
pnpm install --frozen-lockfile
# Set this when PostgreSQL 16 commands are outside PATH, as on this Homebrew install.
export WORKTREE_PG_BIN=/opt/homebrew/opt/postgresql@16/bin
pnpm worktree:db provision
pnpm worktree setup
```

Provisioning creates an owner-only directory under
`~/.local/share/boilerblockchain-worktrees/<profile>` with database files, a
private administrative socket, logs, and a mode-600 environment file. It refuses
to reuse an existing directory. The test data is disposable. The dev data
persists across server restarts. Use synthetic fixtures only and keep the
environment and database files local.

For daily work, if the PostgreSQL server has stopped, set `WORKTREE_PG_BIN`
again as needed and run `pnpm worktree:db start`. Then use:

```sh
pnpm worktree dev
```

Open `http://localhost:3003/login` for Codex or
`http://localhost:3004/login` for Claude, or `http://localhost:3005/login` for integration. Use a separate browser profile for
each instance when testing authentication. Cookies are shared by hostname across
ports. Continue as local admin uses synthetic data.

Commands use `localhost`. To use `127.0.0.1` instead, start with
`APP_ORIGIN=http://127.0.0.1:3004 pnpm worktree dev` (your own port) and open exactly that address. The
other one is refused.

`pnpm worktree build` followed by `pnpm worktree hosted-auth` checks sign-in on the production build
through a local HTTPS proxy. `pnpm worktree save-dialogs` checks the same build in headless Chrome: it saves
decisions and action items repeatedly, and checks failures, retries and double submission. Set `CHROME_PATH`
if Chrome is not in its usual place.

After schema work, use the guarded operations:

```sh
pnpm worktree generate --name workspace_modules
pnpm worktree migrate
pnpm worktree replay
pnpm worktree test
pnpm typecheck
pnpm lint
pnpm worktree build
```

Run the build before starting dev, or stop that worktree's dev process first,
because both write to its local `.next` directory. Run one Vitest suite at a
time per disposable database.

The launcher selects and validates URLs from its
own local environment file, checks database markers, and supplies explicit
environment values to Next.js, Drizzle, and Vitest. Plain Stage 2 commands and
direct Drizzle database operations are blocked inside feature worktrees. Replay
uses a separate local database-creation role and cleans up only the uniquely
named database it created. Local profiles do not require a paid service.
