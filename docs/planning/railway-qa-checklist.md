# Railway QA checklist

Status: **in progress since 2026-12-28.** `boilerblockchain-qa` runs `59b50ce`. Preflight, proxy check,
first administrator, hosted save regression, database restart, restore and timed rollback passed. The rest is in
[Hosted QA procedures](hosted-qa-procedures.md). The boxes below were not ticked one by one.

A temporary rehearsal with **synthetic data and test wallets only**. Railway is not the production host,
and results do not carry over to one. Commands and reasons are in
[Deployment readiness](deployment-readiness.md). Stop at the first failure.

## Before

- [ ] Approved: the project, a spending limit, and who operates it
- [ ] Commit to deploy: `________`. CI is green for it
- [ ] Two or more test wallets that hold nothing. No real names, contacts or minutes

## Create

- [ ] New Railway project, separate from coursework. Automatic deploys off
- [ ] PostgreSQL pinned to **16**, with no public address
- [ ] `btree_gist` available
- [ ] Roles `workspace_migrator` and `workspace_app`, with new passwords
- [ ] `workspace` uses `workspace_app`. Only `migrate` has migrator credentials
- [ ] `APP_ORIGIN` is the exact Railway HTTPS address, without a final slash
- [ ] New `AUTH_STATE_SECRET`. `TRUSTED_PROXY=railway`
- [ ] `NPM_CONFIG_PRODUCTION=false` and `RAILPACK_PRUNE_DEPS=false` on all three code services
- [ ] Restart check on `/api/health`, never `/api/ready`

## Deploy

- [ ] `migrate` finished
- [ ] Audit `REVOKE` applied as `workspace_migrator`
- [ ] `workspace` running: `/api/health` and `/api/ready` return 200
- [ ] **Preflight says `APPROVED`.** Otherwise stop
- [ ] **Proxy check:** 25 forged addresses, 10 accepted, then 429. The database shows the real address

## Use

- [ ] A test wallet requests access. `pnpm admin:bootstrap` shows it, then creates the administrator
- [ ] A second bootstrap is refused
- [ ] A second administrator is approved
- [ ] [Real-wallet checklist](wallet-verification.md) at this address, including Coinbase Wallet on a phone
- [ ] `/login?next=%2F%5Cexample.com` opens Home after sign-in
- [ ] A synthetic board meeting, decision and action item, from start to finish
- [ ] `sweep-auth` ran and printed counts

## Fail and recover

- [ ] Restart PostgreSQL: `/api/ready` returns 503, then 200, without restarting the application
- [ ] Back up, then restore into a new database
- [ ] On the restored copy: `REVOKE`, then preflight `APPROVED`, row counts match, sign-in works
- [ ] Roll back to the previous build, and record how long it took

## Finish

- [ ] Results, commit, dates and actual cost recorded in [status](status.md)
- [ ] Project deleted when no longer needed, with its backups and secrets
