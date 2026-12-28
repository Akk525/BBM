# Deployment readiness

Status: **plan for review.** Nothing has been provisioned, and provisioning is not approved.

## Three environments

| | Local development | Hosted QA | Organizational production |
| --- | --- | --- | --- |
| Purpose | Build and test | Rehearse real hosting: HTTPS, proxy, wallets, backups | Real club records |
| Host | Developer's computer | **Railway, temporary**, run by the project lead | **Undecided** |
| Address | `localhost` | Railway-generated HTTPS address | **Undecided** |
| Data | Synthetic | Synthetic organization only | Real |
| Wallets | Throwaway keys | Isolated test wallets that hold nothing | Members' own |
| Database | Disposable PostgreSQL 16 | Its own PostgreSQL 16 | Its own PostgreSQL 16 |
| Credentials | Synthetic | Dedicated to QA | Dedicated to production |

- **Railway is for QA only.** It is not the chosen production host. Passing QA there does not select it.
- **Undecided:** permanent host, who owns the infrastructure, production domain and running costs.
- Never copy data, secrets or databases between environments. The coursework deployment is separate
  from all three.

### What any host must provide

The application is an ordinary Node.js server with PostgreSQL. A host needs:

- Node 24, one long-running `pnpm start` process, and the settings listed below.
- PostgreSQL 16 with `btree_gist` on a private address, with separate owner and runtime roles.
- HTTPS on one public address, passing the public host in `Host` or `X-Forwarded-Host`.
- A restart check on `/api/health`. **Never** use `/api/ready` for restarts: a database outage would
  restart a healthy application. Use it for deploy checks and monitoring.
- A way to run three commands: `pnpm db:migrate`, `pnpm admin:bootstrap` and, daily, `pnpm sweep:auth`.
- Backups that have been restored successfully, and a copy outside the host.
- A proxy that replaces any visitor-supplied address header. Without one, `TRUSTED_PROXY=none` is
  safe, but all visitors share one sign-in limit.

Provider knowledge in the code is limited to the `TRUSTED_PROXY` setting, read in
`lib/http/client-ip.ts`. A host that states the visitor's address differently needs one new value there.

## Railway QA

Railway facts were read from the linked pages on 2026-12-27; check them again before use.

A **new Railway project, separate from the coursework project**, in one region:

| Service | Purpose | Start command | Notes |
| --- | --- | --- | --- |
| `workspace` | The application | `pnpm start` | One replica. The only public address |
| `Postgres` | Database | Railway's image | Pin `postgres-ssl:16`. No public TCP proxy |
| `sweep-auth` | Daily cleanup | `pnpm sweep:auth` | Cron `0 9 * * *` (UTC) |
| `migrate` | Migrations, run by hand | `pnpm db:migrate` | Restart policy Never. The only service with migrator credentials |

Settings for all code services:

- Same repository commit for each. **Automatic deploys off.**
- **Keep development dependencies.** `migrate`, `sweep-auth`, bootstrap and the preflight need `tsx` and
  `drizzle-kit`. On every code service set `NPM_CONFIG_PRODUCTION=false`, because `NODE_ENV=production`
  otherwise makes `pnpm install` leave them out without an error. On Railway also set
  `RAILPACK_PRUNE_DEPS=false`, so the build does not remove them later.
- `workspace` health check: `/api/health`. Railway
  [keeps checking after a deploy and restarts a failing service](https://docs.railway.com/deployments/healthchecks),
  so `/api/ready` would restart the application during a database outage. Check `/api/ready` by hand after
  each deploy. An outside monitor may poll it at any rate: each check uses its own short connection,
  one at a time, never the application's.
- Railway [skips a scheduled run while the last one is active](https://docs.railway.com/cron-jobs).
- These settings are listed here, not in a `railway.json`, because that file would also apply to a
  coursework deployment made from this repository.

## Database

The roles and SQL apply to every hosted environment.

- **Pin PostgreSQL 16.** On Railway this must be explicit: the coursework database there runs 18.
- Migration `0013` needs `btree_gist`. Railway's image
  [ships the modules that come with PostgreSQL](https://docs.railway.com/databases/postgresql). Confirm on
  the new database first: `SELECT name FROM pg_available_extensions WHERE name = 'btree_gist';`

| Role | Used by | Can |
| --- | --- | --- |
| Host's superuser (`postgres`) | Setup and recovery only | Everything |
| `workspace_migrator` | `migrate`, logical backups | Own the database and its tables |
| `workspace_app` | `workspace`, `sweep-auth`, bootstrap | Read and write rows. Only read and add to `activity`, the audit |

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

### Audit restriction and preflight

The application only adds audit entries. Its role must not be able to change or delete them, because
one entry records that bootstrap was used. **The grants above allow it, so this step is always needed:**

1. **Apply.** As `workspace_migrator`, after the first migration and after **every** restore:

   ```sql
   REVOKE UPDATE, DELETE ON TABLE activity FROM workspace_app;
   ```

   Restoring into a database prepared with the grants above gives the rights back without a warning.
2. **Verify.** Run the preflight in a shell in the application's own service, so it checks the role the
   application really uses:

   ```sh
   pnpm exec tsx scripts/deployment-preflight.ts
   ```

3. **`APPROVED` and exit code 0:** continue. **`REFUSED`:** the environment is not approved. Do not
   bootstrap, share the address or add records. Fix what it names and run it again.

It changes nothing. It checks PostgreSQL 16, `btree_gist`, that the role is not an owner or
administrator, the audit restriction, and ordinary access to every other table. It does **not** check
the proxy, the settings or the backups. **Nothing runs it automatically**, and the application does not
notice a wrong role by itself: [follow-up 2](operational-readiness-follow-ups.md).

The owner and superuser can still change the audit.

## Settings and secrets

| Setting | Value | Secret |
| --- | --- | --- |
| `APP_ORIGIN` | Exact public address. For QA, the Railway-generated one | No |
| `TRUSTED_PROXY` | Railway QA: `railway`, set **before** the [proxy check](#proxy-check), and kept only if it passes. Any host with no supported value: `none` | No |
| `DATABASE_URL` | Private address, as the role above | **Yes** |
| `AUTH_STATE_SECRET` | New value from `openssl rand -hex 32` | **Yes** |
| `MAINNET_RPC_URL` | Ethereum mainnet endpoint | If it contains a key |
| `NODE_ENV` | `production` | No |
| `NPM_CONFIG_PRODUCTION` | `false`, on every code service. Keeps the tools the commands need | No |

- Every service validates all of these. `migrate` and `sweep-auth` can use a different valid
  `AUTH_STATE_SECRET`, because they never use it.
- The build works with placeholder values, so real secrets are not needed at build time.
- Do not run migrations as a [pre-deploy command](https://docs.railway.com/deployments/pre-deploy-command):
  it would put migrator credentials in the application's settings.
- Keep secrets in the host's settings and one password manager. Reuse nothing between environments.
- **Rotation:** change the database password and `DATABASE_URL` together. Changing `AUTH_STATE_SECRET`
  only cancels access requests in progress. To sign everyone out, delete the `session` rows.
- **Address rules:** [ADR 0006](adr/0006-canonical-public-origin.md). Decide the production
  domain before real people sign in, because wallets show it when they sign.

### Coursework deployment

Its settings were read, not changed. It was uploaded directly rather than connected to GitHub, so
merging does not redeploy it. It uses its own startup script, `scripts/railway-coursework-init.ts`, and
passcode settings that are **not in this repository**. Leave it on its current version. Replacing it with
this branch would need that script, plus:

- `APP_ORIGIN=https://workspace-production-c485f574.up.railway.app`. Without it the server will not start.
- `TRUSTED_PROXY=railway`. Without it all visitors share one sign-in limit.

## Deploy

1. On the exact commit: typecheck, lint, both test suites, build, `pnpm worktree replay`,
   `pnpm worktree hosted-auth` and `pnpm worktree save-dialogs`.
2. Take a backup and note the time. Skip only for the empty first install.
3. For a schema change, rehearse it on a restored copy.
4. Run `migrate` and check that it finished. **First install:** apply the audit `REVOKE`.
5. Deploy `workspace`. Wait for `/api/health`, then check that `/api/ready` returns 200.
6. Run the [preflight](#audit-restriction-and-preflight). Stop unless it says `APPROVED`.
7. First install, or any change of host or proxy: run the [proxy check](#proxy-check).
8. Check sign-in, Home and one board meeting. Record the commit, time, person and preflight result.

### Proxy check

This shows whether the host's proxy replaces an address that a visitor forged. Railway's documentation
implies it does but does not say so. **Local tests cannot show it**, because they use our own proxy.
Do this with synthetic data, before anyone else has the address.

1. Set `TRUSTED_PROXY=railway` and deploy. **The check means nothing with `none`:** everyone then shares
   a limit of 60, so all 25 requests succeed whatever the proxy does.
2. Send 25 requests within one minute, each with a different forged address:
   `for i in $(seq 1 25); do curl -s -o /dev/null -w '%{http_code}\n' -H "X-Real-IP: 192.0.2.$i" https://YOUR-ADDRESS/api/auth/nonce; done`
3. The first 10 must return 200 and the rest 429. If a new minute starts partway, up to 20 can
   succeed, so run it again. If all 25 return 200, forged addresses are believed.
4. In the database, run
   `SELECT DISTINCT issued_to_ip FROM auth_nonce WHERE created_at > now() - interval '5 minutes';`
   It must show your real address: not `unknown`, and nothing starting with `192.0.2.`.
5. If either check fails, set `TRUSTED_PROXY=none`, redeploy and stop. That is safe, but all visitors
   share one limit, so do not invite real people until it is solved.

## Roll back

- **Application:** redeploy the previous build, if it works with the current schema.
- **Schema:** there are no down migrations. Prefer a corrective migration.
- **Damaged data:** restore into a new database and apply the audit `REVOKE`. Change `DATABASE_URL`,
  redeploy, and run the preflight before anyone uses it. Everything written after the backup is lost, so two owners must agree.

## First administrator

The preflight must say `APPROVED` first. In QA, use a test wallet and one operator. Steps 1 and 4 apply
to production.

1. Two officers agree in writing who it is.
2. That person opens the site, signs in with their wallet and submits an access request.
3. An operator opens a shell in the application's service (on Railway,
   [`railway ssh`](https://docs.railway.com/cli/ssh)) and runs `pnpm admin:bootstrap 0xWALLET`. This only
   shows the name and wallet.
4. The operator confirms the wallet with that person by voice or in person.
5. The operator runs it again with `--confirm` and the last six characters.
6. The new administrator signs in and approves a **second** administrator the same day.

It asks for no private key or seed phrase; never type one. If it refuses, nothing was changed.

**It works once per database.** It refuses if any administrator account exists, even archived, or if the
audit records an earlier use. Nothing in the application removes either. Two things can still undo it,
both needing owner access: editing the database directly, or restoring a backup from before bootstrap.
After such a restore, apply the audit `REVOKE`, run the preflight, then repeat steps 1 to 6.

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

- **Production:** the host is undecided. Require daily backups, a tested restore and the independent copy.
- **Railway QA:** daily, weekly and monthly backups. On Pro, new databases
  [start with them on](https://docs.railway.com/volumes/backups). Also turn on
  [point-in-time recovery](https://docs.railway.com/volumes/point-in-time-recovery), which keeps about four
  weeks and restores into a new service.
- **Independent copy (production):** a weekly encrypted `pg_dump`, stored outside the host and readable
  by both owners. Railway, for example, restores its backups only into the same project.
- **Production target to agree:** lose at most 24 hours of work, and recover within one day.
- **After every restore, of any kind:** apply the audit `REVOKE`, then run the preflight.
- **Test:** restore before any real data, then every semester. Compare row counts, open a meeting and a
  decision, and record who did it and how long it took.

## Cleanup

`sweep-auth` prints one line of counts. Check it monthly. `"complete": false` means more remains, so run
it again. A failed or missed run is harmless, because expired records are already rejected.
[ADR 0007](adr/0007-prelaunch-operations.md) lists what it deletes and what it never touches.

## Ownership and handover

**QA** belongs to the project lead, who controls and pays for it. Delete it when it is no longer needed.
Production ownership is **undecided**. These are requirements for that decision:

- The infrastructure belongs to the club, not to one student. Two officers are administrators, and the
  payment method is the club's.
- Two people hold the password manager, the domain login and the encrypted backup key.
- **Each leadership change:** add the new owners and administrators first, confirm they can sign in,
  then remove the old ones. Rotate the database passwords, and review Admin › Access.
- Turn on two-factor sign-in for the host, GitHub, the domain and the password manager.

## Costs

**Production costs are undecided**, because the host is. These estimates are for Railway QA only:

| Item | Pro | Hobby |
| --- | --- | --- |
| Subscription | $20, includes $20 of usage | $5, includes $5 of usage |
| Estimated usage | About $7 | About $7 |
| **Monthly total** | **About $20** | **About $7** |

- **Assumptions:** 0.5 GB of memory and 0.05 vCPU on average, 5 GB of storage and backups, and little
  traffic, at Railway's [published rates](https://docs.railway.com/pricing/plans). The application used
  about 280 MB in a short local test. The database and processor figures are guesses.
- Not included: a domain, a paid RPC provider, outside monitoring or tax.
- Hobby is enough for synthetic data, unless QA should rehearse Pro's default backups.
- Set an email alert below the hard limit. Reaching the hard limit
  [takes the application offline](https://docs.railway.com/pricing/cost-control).

## Synthetic and real data

- Local, coursework and QA databases hold synthetic records only. Never copy real records into them.
- Seed scripts refuse any database but their local ones. Create QA records through the application.
- The Google Doc stays the board's official minutes until the pilot passes.

## Access request retention

**Adopted as policy, not implemented:** delete denied access requests **90 days** after the decision.
Until that is built, they are kept, and an owner must delete one by hand if its applicant asks.

A future implementation must:

- Delete only `denied` rows whose `decided_at` is more than 90 days old. Never `pending` or `approved`.
- Keep the audit entries, which hold no name, contact or message.
- Lock and recheck each row, so a new request from the same wallet is never deleted.
- Record a count, never personal details, and run in small batches like `sweep:auth`.
- Say on the request form how long details are kept.
- Cover backups: deleted details remain in them until they expire.

## Accepted risk for the controlled pilot

Someone who knows a member's wallet address can use up its five sign-in attempts each minute and keep
that member from signing in. They cannot sign in as them, and existing sessions keep working. This is
accepted for a small pilot with known people. Before wider use, count only correctly signed attempts
against the wallet, or decide again.

## Order of work

**Approval** marks a decision for you.

**Railway QA** ([checklist](railway-qa-checklist.md))

1. **Approval:** create the project, its spending limit, roles, settings and a synthetic database.
2. Migrate, apply the audit restriction and deploy. Run the preflight and the proxy check.
3. Run the [real-wallet checklist](wallet-verification.md) with test wallets.
4. Do a restore test, with the preflight on the restored copy, and a timed rollback.
5. Rehearse the [board meeting pilot](board-meeting-pilot.md) with synthetic records.

**Organizational production**

6. **Approval:** choose the host, owners, domain and budget.
7. **Approval:** provision it, and repeat steps 2 to 4 there. QA results do not carry over to another host.
8. Create the first two administrators in an empty database.
9. **Approval:** run the pilot over two real meetings.

## Still to verify outside this repository

On Railway QA:

- [ ] The preflight: version 16, `btree_gist`, restricted role and audit restriction
- [ ] The proxy replaces a forged `X-Real-IP`
- [ ] A backup and point-in-time restore, with the preflight afterwards
- [ ] `/api/ready` during a real database restart, and recovery without an application restart
- [ ] Real wallets in real browsers, including Coinbase Wallet on a phone
- [ ] Actual usage after two weeks

On the production host, once chosen: all of the above that apply, plus its ownership and handover.
