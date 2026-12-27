# Deployment readiness

Status: **plan for review.** Railway is the approved architecture. Creating it, paying for it and
choosing a domain are **not** approved, and nothing has been provisioned. Provider facts were read from
the linked pages on 2026-12-27; check them again before buying.

## Architecture

A **new Railway project, separate from the coursework project**, in one region:

| Service | Purpose | Start command | Notes |
| --- | --- | --- | --- |
| `workspace` | The application | `pnpm start` | One replica. The only public address |
| `Postgres` | Database | Railway's image | Pin `postgres-ssl:16`. No public TCP proxy |
| `sweep-auth` | Daily cleanup | `pnpm sweep:auth` | Cron `0 9 * * *` (UTC) |
| `migrate` | Migrations, run by hand | `pnpm db:migrate` | Restart policy Never. The only service with migrator credentials |

Settings for all code services:

- Same repository commit for each. **Automatic deploys off.**
- Do not prune development dependencies: the commands need `tsx` and `drizzle-kit`.
- `workspace` health check: `/api/health`. Railway
  [keeps checking after a deploy and restarts a failing service](https://docs.railway.com/deployments/healthchecks),
  so `/api/ready` would restart the application during a database outage. Check `/api/ready` by hand after
  each deploy, or from an outside monitor.
- Railway [skips a scheduled run while the last one is active](https://docs.railway.com/cron-jobs).
- These settings are listed here, not in a `railway.json`, because that file would also apply to a
  coursework deployment made from this repository.

## Database

- **Pin PostgreSQL 16.** The coursework database runs version 18, so Railway's default is not the
  version we test on.
- Migration `0013` needs `btree_gist`. Railway's image
  [ships the modules that come with PostgreSQL](https://docs.railway.com/databases/postgresql). Confirm on
  the new database first: `SELECT name FROM pg_available_extensions WHERE name = 'btree_gist';`

| Role | Used by | Can |
| --- | --- | --- |
| Railway's `postgres` | Setup and recovery only | Everything |
| `workspace_migrator` | `migrate`, logical backups | Own the database and its tables |
| `workspace_app` | `workspace`, `sweep-auth`, bootstrap | Read and write rows only |

```sql
-- As postgres. Set each password separately, never in a file or chat.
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

## Settings and secrets

| Setting | Value | Secret |
| --- | --- | --- |
| `APP_ORIGIN` | Exact public address, such as `https://workspace.example.org` | No |
| `TRUSTED_PROXY` | `railway` | No |
| `DATABASE_URL` | Private address, as the role above | **Yes** |
| `AUTH_STATE_SECRET` | New value from `openssl rand -hex 32` | **Yes** |
| `MAINNET_RPC_URL` | Ethereum mainnet endpoint | If it contains a key |
| `NODE_ENV` | `production` | No |

- Every service validates all of these. `migrate` and `sweep-auth` can use a different valid
  `AUTH_STATE_SECRET`, because they never use it.
- The build works with placeholder values, so real secrets are not needed at build time.
- Do not run migrations as a [pre-deploy command](https://docs.railway.com/deployments/pre-deploy-command):
  it would put migrator credentials in the application's settings.
- Keep secrets in Railway and one shared password manager. Reuse nothing from coursework or local work.
- **Rotation:** change the database password and `DATABASE_URL` together. Changing `AUTH_STATE_SECRET`
  only cancels access requests in progress. To sign everyone out, delete the `session` rows.
- **Address rules:** [ADR 0006](adr/0006-canonical-public-origin.md). Decide the domain before real
  people sign in, because wallets show it when they sign.

### Coursework deployment

Its settings were read, not changed. It was uploaded directly rather than connected to GitHub, so
merging does not redeploy it. It uses its own startup script, `scripts/railway-coursework-init.ts`, and
passcode settings that are **not in this repository**. Leave it on its current version. Replacing it with
this branch would need that script, plus:

- `APP_ORIGIN=https://workspace-production-c485f574.up.railway.app`. Without it the server will not start.
- `TRUSTED_PROXY=railway`. Without it all visitors share one sign-in limit.

## Deploy

1. On the exact commit: typecheck, lint, both test suites, build, `pnpm worktree replay` and
   `pnpm worktree hosted-auth`.
2. Take a backup and note the time. Skip only for the empty first install.
3. For a schema change, rehearse it on a restored copy.
4. Run `migrate`. Check that it finished.
5. Deploy `workspace`. Wait for `/api/health`, then check that `/api/ready` returns 200.
6. Check sign-in, Home and one board meeting. Record the commit, time and person.

**First install only,** check that Railway replaces a forged address, which its documentation implies
but does not state:

1. Run `curl -H "X-Real-IP: 192.0.2.1" https://YOUR-ADDRESS/api/auth/nonce`.
2. In the database, run
   `SELECT issued_to_ip FROM auth_nonce ORDER BY created_at DESC LIMIT 1;`
3. It must show your real address. If it shows `192.0.2.1`, set `TRUSTED_PROXY=none` and stop.

## Roll back

- **Application:** redeploy the previous build, if it works with the current schema.
- **Schema:** there are no down migrations. Prefer a corrective migration.
- **Damaged data:** restore into a new database, check it, then change `DATABASE_URL`. Everything
  written after the backup is lost, so two owners must agree.

## First administrator

1. Two officers agree in writing who it is.
2. That person opens the site, signs in with their wallet and submits an access request.
3. An operator opens a shell in `workspace` with
   [`railway ssh`](https://docs.railway.com/cli/ssh) and runs `pnpm admin:bootstrap 0xWALLET`. This only
   shows the name and wallet.
4. The operator confirms the wallet with that person by voice or in person.
5. The operator runs it again with `--confirm` and the last six characters.
6. The new administrator signs in and approves a **second** administrator the same day.

It asks for no private key or seed phrase; never type one. If it refuses, nothing was changed. After it
succeeds once it cannot be used again.

### If every administrator loses wallet access

There is **no tool for this, on purpose**: a shortcut would let anyone with server access take over.

- **Prevent it:** keep at least two administrators, each with their own wallet and backup. If one still
  has access, they approve the other's new wallet as a new account and archive the old one.
- **Recover from it:**
  1. Two officers confirm in writing that all administrator wallets are lost, and who should regain
     access. Check their identity in person.
  2. Take a backup. That person signs in with a new wallet and submits an access request.
  3. Write a one-time change for this case. It must use the administrator-set lock, approve that
     request, archive the lost accounts, end their sessions, and record an audit entry.
  4. Have a second person review it, and rehearse it on a restored copy.
  5. Run it with both owners present. Record the time and commit, then remove it.
  6. Approve a second administrator, and review recent activity.

## Backups and restoration

- **Railway:** daily, weekly and monthly backups. On Pro, new databases
  [start with them on](https://docs.railway.com/volumes/backups). Also turn on
  [point-in-time recovery](https://docs.railway.com/volumes/point-in-time-recovery), which keeps about four
  weeks and restores into a new service.
- **Independent copy:** a weekly encrypted `pg_dump`, stored outside Railway and readable by both owners.
  Railway backups restore only into the same project, so they don't cover a lost account.
- **Target to agree:** lose at most 24 hours of work, and recover within one day.
- **Test:** restore before any real data, then every semester. Compare row counts, open a meeting and a
  decision, and record who did it and how long it took.

## Cleanup

`sweep-auth` prints one line of counts. Check it monthly. `"complete": false` means more remains, so run
it again. A failed or missed run is harmless, because expired records are already rejected.
[ADR 0007](adr/0007-prelaunch-operations.md) lists what it deletes and what it never touches.

## Ownership and handover

- The Railway workspace belongs to the club, not to one student. Two officers are workspace admins, and
  the payment method is the club's. The coursework project stays in its personal workspace.
- Two people hold the password manager, the domain login and the encrypted backup key.
- **Each leadership change:** add the new owners and administrators first, confirm they can sign in,
  then remove the old ones. Rotate the database passwords, and review Admin › Access.
- Turn on two-factor sign-in for Railway, GitHub, the domain and the password manager.

## Costs

| Item | Pro (recommended) | Hobby |
| --- | --- | --- |
| Subscription | $20, includes $20 of usage | $5, includes $5 of usage |
| Estimated usage | About $7 | About $7 |
| **Monthly total** | **About $20** | **About $7** |

- **Assumptions:** 0.5 GB of memory and 0.05 vCPU on average, 5 GB of storage and backups, and little
  traffic, at Railway's [published rates](https://docs.railway.com/pricing/plans). The application used
  about 280 MB in a short local test. The database and processor figures are guesses.
- Not included: a domain, a paid RPC provider, outside monitoring or tax.
- Pro is recommended for its default backups and shared club workspace.
- Set an email alert below the hard limit. Reaching the hard limit
  [takes the application offline](https://docs.railway.com/pricing/cost-control).

## Synthetic and real data

- Three separate databases: local synthetic, coursework synthetic, production real. Never copy real
  records into the first two.
- Never run a seed script in production. They refuse any database but their local ones.
- The Google Doc stays the board's official minutes until the pilot passes.

## Order of work

**Approval** marks a decision for you.

1. **Approval:** budget, workspace owners, and the final address.
2. **Approval:** create the project, roles, settings and backups.
3. Migrate and deploy with synthetic records. Do the address check, a restore test and a timed rollback.
4. Run the [real-wallet checklist](wallet-verification.md) at the final HTTPS address.
5. Empty the database by recreating it, then create the first two administrators.
6. **Approval:** run the [board meeting pilot](board-meeting-pilot.md) over two real meetings.

## Still to verify outside this repository

- [ ] `btree_gist` and version 16 on the real Railway database
- [ ] Railway replaces a forged `X-Real-IP`
- [ ] A Railway backup and point-in-time restore
- [ ] Real wallets in real browsers, including Coinbase Wallet on a phone
- [ ] Real monthly usage after two weeks
- [ ] How long to keep denied access requests
