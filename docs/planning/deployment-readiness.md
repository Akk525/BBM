# Deployment readiness

Status: **plan for review.** Nothing here has been provisioned, bought or deployed. Provider facts
and prices were read from the linked pages on 2026-12-27; check them again before buying.

## Recommendation

Use **one new Railway project, separate from the coursework project**: one always-on application
service and one PostgreSQL 16 service on the private network. Budget **about $20 a month** on Pro.

- The coursework copy already runs on Railway, so the team has run the app there.
- 20–40 people need one small instance. Replicas, a queue or a cache would add work without benefit.
- Railway's proxy always reports HTTPS and [passes the original host](https://docs.railway.com/networking/public-networking/specs-and-limits),
  which Server Actions need.

**Alternative:** Render. It is slightly cheaper and has point-in-time recovery on its entry plan, but
the team would be learning a new platform.

## Costs

| Item | Railway Pro | Railway Hobby | Render |
| --- | --- | --- | --- |
| Plan | $20, includes $20 of usage | $5, includes $5 of usage | $0 |
| App and database | About $9 of usage (estimate) | About $9 of usage (estimate) | [$7 app + $6 database](https://render.com/pricing) |
| Storage and backups | Under $2 (estimate) | Under $2 (estimate) | $0.30 per GB |
| **Monthly total** | **About $20** | **About $9–11** | **About $14–16** |

The usage estimate assumes 0.75 GB of memory and 0.05 vCPU on average, at Railway's
[$10 per GB and $20 per vCPU](https://docs.railway.com/pricing/plans). It has not been measured. A
custom domain is optional and costs extra; the provider's own subdomain works. Set a spending limit.

Pro is recommended because new databases there
[start with daily, weekly and monthly backups](https://docs.railway.com/volumes/backups). On Hobby they
must be turned on by hand.

## Database

- Use PostgreSQL **16**, the version all checks ran on. Do not accept a newer default.
- `btree_gist` is required by migration `0013`. Railway's image
  [ships the modules that come with PostgreSQL](https://docs.railway.com/databases/postgresql), and
  [Neon](https://neon.com/docs/extensions/pg-extensions) and
  [Render](https://render.com/docs/postgresql-extensions) list it. Confirm on the real instance first:
  `SELECT name FROM pg_available_extensions WHERE name = 'btree_gist';`
- Keep the database off the public internet. Use the provider's private address.

### Separate privileges

| Role | Used by | Can |
| --- | --- | --- |
| Provider superuser | Setup and recovery only | Everything |
| `workspace_migrator` | Migrations and logical backups | Own the database and its tables |
| `workspace_app` | The running application | Read and write rows. No schema changes, no truncation |

```sql
-- As the provider superuser. Set each password separately, never in a file or chat.
CREATE ROLE workspace_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE workspace_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE workspace OWNER workspace_migrator;
REVOKE ALL ON DATABASE workspace FROM PUBLIC;
GRANT CONNECT ON DATABASE workspace TO workspace_app;
-- As workspace_migrator, in the new database, before the first migration.
GRANT USAGE ON SCHEMA public TO workspace_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO workspace_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO workspace_app;
```

**Tested** on a throwaway local PostgreSQL 16 cluster: `workspace_migrator` applied all 14 migrations,
including `btree_gist`, without superuser rights. `workspace_app` could write to all 39 tables and was
refused table creation, alteration and the migration history. The application itself has not yet been
run as `workspace_app`.

## Configuration and secrets

| Setting | Value | Secret |
| --- | --- | --- |
| `APP_ORIGIN` | Exact public address, such as `https://workspace.example.org` | No |
| `DATABASE_URL` | Private address, as `workspace_app` | **Yes** |
| `AUTH_STATE_SECRET` | New value from `openssl rand -hex 32` | **Yes** |
| `MAINNET_RPC_URL` | Ethereum mainnet endpoint | If it contains a key |
| `NODE_ENV` | `production` | No |

- The build and migration commands read the same settings, so each needs all of them. Give the build
  a placeholder database URL and secret if the platform allows it.
- Keep the migrator and superuser passwords out of the application service. A Railway
  [pre-deploy command](https://docs.railway.com/deployments/pre-deploy-command) sees the application's
  settings, so do **not** use one for migrations.
- Store secrets in the platform and one shared password manager with two owners. Do not reuse any
  coursework or local value.
- Changing `AUTH_STATE_SECRET` only cancels access requests in progress. To sign everyone out, delete
  the `session` rows.
- See [ADR 0006](adr/0006-canonical-public-origin.md) for `APP_ORIGIN`. Decide the final domain first:
  people's wallets show it when they sign.

**Coursework copy:** set `APP_ORIGIN` there **before** this branch is ever deployed to it, or it will
refuse to start.

## First administrator

Someone must approve the first account, and the application has no administrator yet. **No tool for
this exists; building it needs approval.** Proposed command, run once by an operator:

1. Two club officers agree in writing who the first administrator is.
2. That person signs in with their wallet and submits an access request. This proves the wallet.
3. The operator runs the command with that request's ID. It shows the name and address and asks the
   operator to type the address's last six characters.
4. In one transaction, under the administrator-set lock, it stops if any administrator exists, creates
   the member, and records `account.bootstrap_administrator`.
5. That administrator approves a second one. Keep at least two.

It would take no wallet key, and would be useless once an administrator exists. Never insert the row by
hand: that leaves no audit record.

## Migrations and rollback

1. Turn off automatic deploys. Run typecheck, lint, tests, build and `pnpm worktree hosted-auth`.
2. Take a backup and note the time.
3. Rehearse the migration on a restored copy.
4. Run `pnpm db:migrate` as `workspace_migrator` from a one-off job, never from the application.
5. Deploy the application, then check sign-in, Home and one board meeting.

There are no down migrations. **Application rollback:** redeploy the previous build, if it works with
the new schema. **Schema rollback:** prefer a corrective migration. Restore only if data is damaged,
because everything written since the backup is lost. Restore into a new database, check it, then change
`DATABASE_URL`.

## Backups and restoration

- **Provider:** daily, weekly and monthly backups. Turn on
  [point-in-time recovery](https://docs.railway.com/volumes/point-in-time-recovery), which keeps about
  four weeks and restores into a new service.
- **Independent copy:** a weekly encrypted `pg_dump`, stored outside Railway and readable by two
  officers. Railway backups [restore only into the same project](https://docs.railway.com/volumes/backups),
  so they don't protect against losing the account.
- **Target to agree:** lose at most 24 hours of work, and recover within one day.
- **Restore test:** before real data, then every semester. Compare row counts, open a meeting and a
  decision, and record who did it and how long it took.

**Tested locally:** a dump of a near-empty database restored into a second one with the same 14 migrations,
219 constraints, 100 indexes and 6 triggers. **Not tested:** any provider's backup or restore.

## Synthetic and real data

- Three separate databases: local synthetic, coursework synthetic, production real. Never copy real
  records into the first two.
- Never run a seed script in production. The seed scripts refuse any database but their local ones.
- Production starts empty. The pilot adds only the people and records it needs.
- The Google Doc stays the board's official minutes until the pilot passes.

## Before real data

- [ ] **Rate limits trust a header the client can set.** They use the first `X-Forwarded-For` value,
  so someone can avoid the per-address limit. The per-wallet limit still applies. Use the one header
  the chosen host guarantees, which is `X-Real-IP` on Railway. This needs a small code change.
- [ ] Build and test the first-administrator command.
- [ ] Run the application as `workspace_app` against the test suite's main flows.
- [ ] Add security headers, at least HSTS and a ban on framing. None are set today.
- [ ] Add a health check that also tests the database. `/login` works without one.
- [ ] Clean up expired nonces, sessions and rate-limit rows. Nothing removes them today.
- [ ] Choose an RPC provider. The public endpoint used locally has no service guarantee.

## Order of work

Each step needs the one before it. **Approval** marks a decision for you.

1. **Approval:** provider, monthly budget, domain, and two owners for the account.
2. Complete the code items above.
3. **Approval:** create the project. Set up roles, settings, backups and `APP_ORIGIN`.
4. Migrate, deploy, and repeat the restore test there with synthetic records.
5. Run the [real-wallet checklist](wallet-verification.md) against the HTTPS address, including one
   smart-contract wallet if any officer uses one.
6. Remove the synthetic records, then create the first two administrators.
7. **Approval:** run the [board meeting pilot](board-meeting-pilot.md) over two real meetings. Its stop
   conditions apply throughout.
