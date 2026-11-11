# CS348 Stage 2 — Team membership administration

Stage 2 due November 11, 2026. This scope reuses PostgreSQL 16, Drizzle,
Next.js, and TypeScript. It does not change CRM archival, authentication policy,
or the application's visual design. No new dependencies are required.

Current submission materials: [requirements](cs348-stage2-requirements.md),
[checklist](stage2-submission-checklist.md), and
[9:30 recording script](stage2-recording-script.md). The script uses the current
access drawer; historical UI/test records below describe earlier checkpoints.
Stage 2 requires a 5–15-minute demo and totals 65% of the project grade.

## Rubric coverage

| Requirement | Demonstration | Source |
| --- | --- | --- |
| A: database design (10%) | Explain the relations, columns, PKs and FKs below | `db/schema/identity.ts`, `db/schema/organization.ts` |
| B: CRUD (25%) | Grant, read, change role, revoke one team assignment; revoke physically deletes its row | `app/admin/teams/page.tsx`, `app/api/admin/team-memberships/route.ts`, `lib/authz/team-admin.ts:setTeamAccess`, `listTeamAccess` |
| C: report (25%) | Filter by team, role, or both; display matching assignments, distinct members, lead assignments; repeat after mutations | `app/admin/teams/report/page.tsx`, `lib/authz/team-admin.ts:getTeamMembershipReport` |
| D: dynamic UI (5%) | Team dropdown options are queried from the database, including teams with no memberships | `getTeamMembershipReport`, report page's `teams.map()` |

The main CRUD table is **`team_membership`**. A row represents a meaningful club
assignment, identified by a composite primary key. Its role is editable and its
join timestamp is persisted. It is a relational table supporting all four CRUD
operations. Stage 2 asks for changes on “one of your tables”; Stage 1 specifies
**one main table**, possibly with supporting tables. Here the feature directly
manages team assignment records; member and team are reference records. This is
a reasonable fit, but the text does not explicitly settle acceptance of an
association table as the main table. That interpretation remains the only
identified feature-scope risk. Explain the persisted role, timestamp, composite
key, and direct CRUD operations; do not claim individual instructor approval.
Permanent deletion of CRM opportunities would contradict their
intentional archival policy and is not part of this submission scope.

## Relevant schema

Unless marked nullable, fields are NOT NULL. All timestamps below are PostgreSQL
`timestamp with time zone`; standalone UUID IDs default to `gen_random_uuid()`.

| Table | Columns | Keys / relationships |
| --- | --- | --- |
| `person` | `id uuid`, `kind person_kind`, `created_at timestamptz DEFAULT now()` | PK `id`; kind is `member` or `external_contact` |
| `member` | `person_id uuid`, `display_name text`, `org_permission org_permission`, `archived_at timestamptz NULL` | PK/FK `person_id → person.id`; permission is `administrator`, `leadership`, or `member` |
| `team` | `id uuid`, `name text`, `slug text`, `description text DEFAULT ''`, `created_at timestamptz DEFAULT now()` | PK `id`; separate UNIQUE constraints on `name` and `slug` |
| `team_membership` | `team_id uuid`, `member_id uuid`, `role team_role DEFAULT 'member'`, `joined_at timestamptz DEFAULT now()` | PK `(team_id, member_id)`; FKs to `team.id` and `member.person_id`; role is `lead` or `member`; index `team_membership_member_id_idx` |

Members and teams have a many-to-many relationship through `team_membership`.
The composite PK prevents duplicate assignments. FKs use NO ACTION; removing an
assignment does not delete its member or team. Archival remains separate from
deleting an association. The report excludes assignments of archived members.

Authentication also uses `wallet_identity` (PK `id`, FK `member_id → member.person_id`,
unique wallet address) and `session` (PK `id`, FKs `member_id → member.person_id`
and `wallet_identity_id → wallet_identity.id`). Full definitions are in
`db/schema/identity.ts` and `db/schema/auth.ts`.

Relevant committed migrations:

- `db/migrations/0000_normal_captain_america.sql`: identity.
- `db/migrations/0001_graceful_lady_bullseye.sql`: authentication.
- `db/migrations/0002_ordinary_penance.sql`: teams, projects, memberships.
- `db/migrations/0004_seed_standing_teams.sql`: database team records.

All seven committed application migrations are applied to the isolated databases.
The safety schemas provisioned by `scripts/stage2-init.sql` are local test/demo
infrastructure, not new application domain tables.

## Actual CRUD path and equivalent SQL

The UI posts `memberId`, `teamId`, and `role` to
`POST /api/admin/team-memberships`. The route checks Origin and the session,
validates UUIDs and `none|member|lead`, then invokes `setTeamAccess()`.
The service rechecks administrator permission, locks an active target member,
and verifies the team inside the write transaction. Only administrators can use
these controls. Leadership does not receive this administrative grant.

These are equivalent parameterized SQL statements generated by the Drizzle
query builder; values are bound parameters, not SQL string concatenation:

```sql
-- CREATE when the pair is absent; UPDATE its role when the pair already exists.
INSERT INTO team_membership (team_id, member_id, role)
VALUES ($1, $2, $3)
ON CONFLICT (team_id, member_id)
DO UPDATE SET role = $3;

-- READ: listTeamAccess reads stored assignments for the editor.
SELECT team_id, member_id, role, joined_at FROM team_membership;

-- READ: independent verification of a particular assignment.
SELECT team_id, member_id, role, joined_at
FROM team_membership WHERE team_id = $1 AND member_id = $2;

-- UPDATE equivalent of the conflict branch above (not a separate runtime path).
UPDATE team_membership SET role = $3 WHERE team_id = $1 AND member_id = $2;

-- DELETE: UI value "none" becomes null in the service.
DELETE FROM team_membership WHERE team_id = $1 AND member_id = $2;
```

The update preserves `joined_at`. Granting twice does not duplicate a row;
revoking an already absent assignment is harmless. The editor redirects after a
successful write. The report is explicitly dynamic; a new request/refresh reads
the committed database state.

## Report query, counts, and dropdown

URL: `/admin/teams/report?team=<team UUID>&role=lead`.
An empty/absent filter means all. Both supplied filters are combined with AND.
The following shows the both-filter case; Drizzle omits unused predicates:

```sql
SELECT m.person_id, m.display_name, t.id, t.name, tm.role, tm.joined_at
FROM team_membership AS tm
JOIN member AS m ON m.person_id = tm.member_id
JOIN team AS t ON t.id = tm.team_id
WHERE m.archived_at IS NULL
  AND tm.team_id = $1
  AND tm.role = $2
ORDER BY t.name, m.display_name, m.person_id;

SELECT count(*) AS assignments,
       count(DISTINCT tm.member_id) AS members,
       count(*) FILTER (WHERE tm.role = 'lead') AS leads
FROM team_membership AS tm
JOIN member AS m ON m.person_id = tm.member_id
JOIN team AS t ON t.id = tm.team_id
WHERE m.archived_at IS NULL
  AND tm.team_id = $1
  AND tm.role = $2;

-- Dynamic dropdown: independent of the selected filters or matching memberships.
SELECT id, name FROM team ORDER BY name, id;
```

An assignment count is not necessarily a person count: one person can belong to
several teams. Lead count counts matching assignments with role `lead`.
Rows, aggregate counts, and team options use a read-only REPEATABLE READ
transaction so they describe one database snapshot. The next request starts a
fresh snapshot and sees committed membership changes.

Zod rejects malformed UUIDs, unknown role values, and repeated filter parameters.
A syntactically valid but nonexistent team is also rejected. Invalid filters show
a reset message, rather than silently returning an unfiltered report. No matches
produce zero counts and an empty-state message. Query failures propagate to
`app/admin/teams/report/error.tsx`, which shows a generic retry view; retry makes a
fresh request. The view does not display connection/error details. Next's
development overlay can still show debugging details during local development.

The team options are database-driven. The role choices are intentionally the
fixed PostgreSQL enum values; the **team** dropdown satisfies requirement D.

## Safe local setup

Prerequisites: Node 24 (`.nvmrc`), pnpm 9.15.0, existing dependencies installed
(`pnpm install --frozen-lockfile` if needed), and PostgreSQL 16 via either Docker
or native binaries. No application `.env` is required for the `stage2:*` commands.
Those commands override application database configuration with fixed isolated
loopback URLs and synthetic authentication configuration.

### Docker option

```sh
docker compose -p bum-stage2 -f docker-compose.stage2.yml up -d --wait
pnpm stage2:setup
pnpm stage2:test
pnpm stage2:dev --hostname 127.0.0.1 --port 3000
```

This Compose file uses loopback port **55483**, tmpfs storage, and no development
`bum_pg` volume. Stop any native disposable cluster using that port first.
Stopping/removing this disposable container loses its demo/test contents:

```sh
docker compose -p bum-stage2 -f docker-compose.stage2.yml down
```

The Docker recipe is provided but was not executed during verification because
the Docker daemon was unavailable. Verification used native PostgreSQL below.

### Native PostgreSQL alternative (verified approach)

Use PostgreSQL 16 binaries in PATH; on this Mac they are in
`/opt/homebrew/opt/postgresql@16/bin`. These commands create a NEW temporary cluster;
do not substitute an existing data directory. Port 55483 must be free.

```sh
export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"
STAGE2_PG_DIR="$(mktemp -d /private/tmp/bum-stage2.XXXXXX)"
initdb -D "$STAGE2_PG_DIR/data" --auth=trust --no-locale -E UTF8
pg_ctl -D "$STAGE2_PG_DIR/data" -l "$STAGE2_PG_DIR/postgres.log" \
  -o "-p 55483 -h 127.0.0.1 -k $STAGE2_PG_DIR" start
psql -h 127.0.0.1 -p 55483 -U "$(id -un)" -d postgres \
  -v ON_ERROR_STOP=1 -f scripts/stage2-init.sql
pnpm stage2:setup
pnpm stage2:test
pnpm stage2:dev --hostname 127.0.0.1 --port 3000
```

After stopping the application with Ctrl+C:

```sh
pg_ctl -D "$STAGE2_PG_DIR/data" stop
```

The initializer creates different roles/databases for tests and the demonstration:
`bum_stage2_test` and `bum_stage2_demo`. Each has a safety marker outside `public`.
Only the test database is truncated. The seed refuses other database names,
roles, hosts, ports, or missing demo markers. Setup checks both markers before
migrating either database. Demo fixtures use synthetic names and fixed UUIDs.
Rerunning setup is additive; it does not reset assignments changed during a demo.
Use the editor to return Demo Casey to "No access" or initialize a fresh cluster.

### Test safety and checks

`tests/setup.ts` intentionally does not load `.env`. It requires an explicit
`TEST_DATABASE_URL` naming the local `bum_stage2_test` database and role, checks
its marker, then supplies it as the test application URL. `db/client.ts` verifies
the URL when NODE_ENV is test. `resetDb()` checks mode, both URLs, and the marker
again before truncation. The demo role is not the test role and cannot satisfy
the test guard. The destructive reset affects public application tables only.

Prefer `pnpm stage2:test`, which supplies the isolated URL. Plain `pnpm test`
without explicit test configuration deliberately fails before any tests execute.
The changed CI workflow initializes fresh disposable databases before migration;
it does not migrate or truncate a deployed database.

```sh
pnpm typecheck
pnpm lint
pnpm stage2:test
# Stop dev before building: Next uses the same .next directory.
pnpm stage2:build
git diff --check
```

Use development mode for the recorded demo: production mode deliberately disables
`/api/auth/dev-login`. `stage2:build` verifies the production compilation without
changing that authentication rule. A production build is not a reason to enable
the development bypass in production. The existing font setup may need network
access during compilation.

## Reproducible demonstration and before/after evidence

Open `http://127.0.0.1:3000/login` and click **Continue as local admin**. No real
wallet, club identity, or blockchain transaction is needed for this synthetic
development demonstration. Open `/admin/teams`, then **Membership report**.

On a fresh seeded demo:

- Demo Avery: Development / member.
- Demo Blake: Operations / Partnerships / lead.
- Demo Casey: no assignments. UUID `34800000-0000-4000-8000-000000000004`.
- Demo Administrator: administrator access, no team assignments.
- Four standing teams are read from PostgreSQL.

The following was observed through the actual browser forms and separate psql
readbacks on November 7, 2026. The browser was refreshed between relevant reads.

| Action on Demo Casey / Research | Stored Casey row | All assignments | All lead assignments | Research + Lead report |
| --- | --- | --- | --- | --- |
| Before mutation | Absent | 2 | 1 | 0 |
| Grant Member, Save | `Research / member` | 3 | 1 | 0 |
| Change to Lead, Save | `Research / lead` | 3 | 2 | 1 |
| Select No access, Save | Physically absent | 2 | 1 | 0 |

Record the same sequence:

1. `/admin/teams/report`: show baseline rows/counts and team options.
2. Select Research + Lead, Apply filters: zero matches.
3. `/admin/teams`: find Demo Casey (search is available), select Member for Research, and click the adjacent checkmark (accessible name: "Save Demo Casey's Research role").
4. Report with Research only: Casey appears; database READ confirms member role.
5. Change the same assignment to Lead and click its save checkmark.
6. Refresh the same Research + Lead URL: Casey appears; counts change to one.
7. Select No access, click its save checkmark, and confirm **Revoke access**. Refresh the same report: zero matches.
8. Reset filters: the original two assignments remain. Casey's person/member rows
   still exist; only the association was deleted.

To show independent persistence evidence, run this read-only query against the
disposable demo database after each write (synthetic local password only):

```sh
PGPASSWORD=synthetic-demo-only psql -h 127.0.0.1 -p 55483 \
  -U bum_stage2_demo -d bum_stage2_demo -c "
SELECT m.display_name, t.name, tm.role, tm.joined_at
FROM team_membership tm
JOIN member m ON m.person_id = tm.member_id
JOIN team t ON t.id = tm.team_id
WHERE tm.member_id = '34800000-0000-4000-8000-000000000004';"
```

Other verified browser behavior: role-only filtering returned Avery; malformed
role showed a reset message; anonymous report navigation redirected to login.
A SELECT permission error was temporarily induced **only on the disposable demo
table**, the generic error view appeared, permissions were restored, and retry
loaded the report successfully. Permission changes are not part of the recording
recipe. Automated tests separately cover non-admin/leadership/archived/missing
actors, dynamic new-team options, no teams, duplicate grants, and invalid filters.

## Verification record

- Baseline before implementation: `pnpm typecheck` and `pnpm lint` passed.
- Dedicated temporary native PostgreSQL cluster: both databases initialized;
  committed migrations applied and synthetic demo seeded with `pnpm stage2:setup`.
- Final `pnpm stage2:test`: **18 files, 75 tests passed**. Includes existing CRM,
  authentication, authorization, identity, team administration and new report/safety
  checks. These are real PostgreSQL integration tests, plus page rendering tests.
- An initial run found two JSX-rendering test failures; Vitest's automatic JSX
  transform was configured and the full suite subsequently passed.
- `pnpm test tests/smoke.test.ts` without TEST_DATABASE_URL: intentionally rejected
  during setup; no tests ran. This verifies the missing-configuration safety gate.
- Typechecking/linting passed after the changes; production compilation succeeded
  with existing wallet-dependency and CSS compatibility warnings.
- Browser automation exercised real HTML CRUD forms, report filters/refresh,
  invalid/empty results, error recovery, development login, and anonymous denial.
- Separate psql reads confirmed the browser writes and physical deletion.
- No deployment, commit, push, real club mutation, or UI overhaul was performed.

The automation's browser snapshots/logs are ignored under `.playwright-mcp/`.
They contain only synthetic local verification data. No claim is made that a
GitHub Actions run was executed for these uncommitted changes.

## AI Usage

OpenAI Codex assisted with repository/issue inspection, implementation of the
membership report, isolated database tooling, automated tests, browser and SQL
verification, recording script/checklist, repository organization, ignore rules,
and this documentation. Existing application code was reused. Generated work was
verified with automated PostgreSQL tests, typecheck, lint, production build,
actual browser forms and independent SQL reads. Current preparation passed
107 tests across 22 files; see the checklist for the current verification record.
Official PostgreSQL constraint and Drizzle insert/select documentation was also
checked; links are in the requirements document. The student must review those
references directly and describe their own actual verification/modifications.
The student must review the source and SQL, verify the demo themselves, and be
able to explain the composite key, upsert, physical deletion, filters, counts,
authorization, and dynamic dropdown. Student review and the final recording are
still pending; this section does not assert they have already occurred. Add any
other AI tools or assistance actually used before submission.

## Recording plan

Use the complete [9:30 recording script](stage2-recording-script.md), including
schema/source display, Casey INSERT/read/UPDATE/DELETE, identical report filters
before/after, database dropdown query/rendering, and AI tool/task/verification
disclosure. It fits the assignment's 5–15-minute limit. ERD is not required.

Do not include private member data or connection secrets in the recording. Show
only the synthetic local environment. Student review and the actual recording
remain submission tasks, not automated test results.

## UI redesign follow-up

The Phase 2 interface uses a shared sidebar, team-assignment matrix, responsive
member cards, and separate report statistics. SQL and authorization paths above
are unchanged. UI audit, current verification, screenshots and limitations are
recorded in [ui-redesign.md](ui-redesign.md). The 75-test record above describes
Phase 1; the later UI verification record includes additional navigation tests.
