# Stage 2 recording script — BoilerBlockchain Workspace

Prepared November 11, 2026. Target length: **9 minutes 30 seconds**, including
clicks, page loads, code switches, and pauses. Read the quoted narration at a
comfortable pace; pause on the evidence until the next timestamp. This is a
rehearsal script, not evidence of a recorded or submitted video.

Reviewed against the assignment text supplied November 11, 2026; see
[requirements and assessment](cs348-stage2-requirements.md). Stage 2 allows a
**5–15-minute** demo; this 9:30 target fits. Stage 1 specifies CRUD on one main
table. The demonstration treats team assignments as the main records, with
members and teams providing reference data. Acceptance of an association table
as the main table is not explicitly settled by the text; see the assessment.
AI tool/task/verification disclosure is required in the recording.
This script supplies the current drawer workflow and replaces historical
matrix-style click instructions in earlier implementation records.

## Before starting the recorder

1. Use only the guarded synthetic environment described in
   `docs/cs348-stage2.md`. Never run `db:seed` against an application database.
   This preparation created a new temporary PostgreSQL 16 cluster at
   `/private/tmp/bum-stage2-recording.xsxhOb/data`, listening on `127.0.0.1:55483`.
   The separate databases are `bum_stage2_demo` and `bum_stage2_test`.
2. The app is run with `pnpm stage2:dev --hostname 127.0.0.1 --port 3000`.
   Use **http://localhost:3000** consistently in browser tabs, including login.
   Existing redirects can canonicalize to localhost; mixing hosts can lose the
   session or fail the Origin check. Use development mode because production
   intentionally disables the local login button. Stop dev before any build.
3. Open `/login`, click **Continue as local admin**, then open two browser tabs:
   **R** at `/admin/teams/report` and **M** at `/admin/teams`. Prepare editor tabs
   with the code ranges below. Use readable font sizes and close unrelated tabs,
   notifications, terminals containing real environment values, and dev tools.
4. Verify the fixture table below. In M, click **Demo Casey** (accessible name
   **Manage access for Demo Casey**) to open the Vertical access drawer. Research
   must say **No access**. Click **Done**. In R, refresh and confirm **2 / 2 / 1**.
   If Casey has Research access from rehearsal, select **No access**, click its
   save checkmark, confirm **Revoke access**, wait, then click **Done**. Do not
   truncate the demo database. Setup is additive, not a reset.
5. Run the read-only SQL below and keep its terminal ready. Team UUIDs and join
   timestamps are generated locally; identify teams by unique slug, not an ID
   copied from another cluster. Expected membership identities, roles, and counts
   are deterministic; freshly created timestamps are not fixed.
6. Verify microphone, capture area, code legibility, and timing in a private
   rehearsal. Review every explanation yourself. No recording has been made by
   this preparation.

| Synthetic member | Fixed UUID suffix (prefix `34800000-0000-4000-8000-`) | Starting assignment |
| --- | --- | --- |
| Demo Administrator | `000000000001` | None; organization administrator |
| Demo Avery | `000000000002` | Development / member |
| Demo Blake | `000000000003` | Operations / Partnerships / lead |
| Demo Casey | `000000000004` | None |

The four team slugs are `development`, `education`, `operations-partnerships`,
and `research`. Do not create extra demo records for the recording.

## Code display bookmarks

Ranges are inclusive, verified against the current source. Show the real code
with line numbers; use the SQL in `docs/cs348-stage2.md` only as an explanatory
equivalent, never as a claim that the app executes handwritten SQL strings.

| Explanation | Exact source and lines |
| --- | --- |
| Person PK; member PK/FK; required fields; archival | `db/schema/identity.ts:4–21` |
| Role enum; team UUID PK, unique name/slug | `db/schema/organization.ts:16–33` |
| Membership FKs, role/time defaults, composite PK/index | `db/schema/organization.ts:35–51` |
| Read stored active members, teams, assignments | `lib/authz/team-admin.ts:86–121` |
| Validated HTTP form → service; none → null; redirect | `app/api/admin/team-memberships/route.ts:8–40` |
| Transaction, administrator check, active target lock, existing team | `lib/authz/team-admin.ts:123–140` |
| Physical DELETE | `lib/authz/team-admin.ts:142–145` |
| INSERT and conflict UPDATE of role | `lib/authz/team-admin.ts:167–173` |
| Browser POST and refreshed persisted state | `app/admin/teams/membership-control.tsx:43–77` |
| Report validation, database team options, SQL predicates | `lib/authz/team-admin.ts:16–48` |
| Report projection, SQL joins, WHERE and ordering | `lib/authz/team-admin.ts:49–62` |
| SQL aggregates, same filters, read-only snapshot | `lib/authz/team-admin.ts:63–81` |
| Dynamic request and report service call | `app/admin/teams/report/page.tsx:10–18` |
| Team database options rendered as HTML; database enum role choices | `app/admin/teams/report/page.tsx:76–97` |
| Drawer reads stored role; missing association → none | `app/admin/teams/team-access-table.tsx:303–336` |

## Expected results throughout the recording

Each count triple is **Assignments / Distinct members / Lead assignments**.
The combined filter always means **Research AND Lead**.

| State of Casey / Research | All teams, all roles | Research, all roles | Research, Lead | Casey database row |
| --- | --- | --- | --- | --- |
| Before | 2 / 2 / 1 | 0 / 0 / 0 | 0 / 0 / 0 | Absent |
| Insert member | 3 / 3 / 1 | 1 / 1 / 0 | 0 / 0 / 0 | One, member |
| Update lead | 3 / 3 / 2 | 1 / 1 / 1 | 1 / 1 / 1 | Same key/time, lead |
| Delete | 2 / 2 / 1 | 0 / 0 / 0 | 0 / 0 / 0 | Absent |

## 0:00–0:40 — Purpose and starting report

**Show/click:** R, unfiltered report. Point to both rows and all three counts.

> “This is BoilerBlockchain Workspace, a club workspace backed by PostgreSQL.
> For Stage 2 I will demonstrate team membership administration: creating,
> reading, updating, and deleting an assignment, then checking a filtered report
> before and after those changes. Everything shown is synthetic data in a local
> disposable database. I am signed in as Demo Administrator. The starting report
> has Avery in Development as a member and Blake in Operations and Partnerships
> as a lead. There are two assignments, two distinct members, and one lead
> assignment. Casey currently has no team access.”

## 0:40–1:55 — Relational design

**Display:** `identity.ts:4–21`, then `organization.ts:26–51`. Point to the enum
at line 13. Spend time highlighting each `.primaryKey()` and `.references()`.

> “A person has a UUID primary key. Member uses person_id as both its primary
> key and a foreign key to person, so membership in the organization extends a
> person record. Display name and organization permission are required. An
> archived timestamp is optional. A team has its own UUID primary key, with
> unique name and slug. These are persisted tables, not arrays in the interface.
>
> “Team membership represents the many-to-many relationship between members and
> teams. team_id references team, and member_id references member. Both columns
> together form the primary key, preventing duplicate assignments for the same
> pair. Role is a database enum, member or lead, and joined_at defaults to the
> insertion time. Those attributes make an assignment a meaningful record to
> edit. Removing an assignment leaves its member and team intact. The foreign
> keys do not cascade those deletions. This submission uses this association as
> the main table for team assignment administration: it stores the assignment,
> its editable role, and its join time. Member and team provide reference data.
> Each operation changes a real persisted assignment record in that table.”

## 1:55–2:45 — Baseline filters and database dropdown

**Click:** R → Team dropdown; show four names. Select **Research**, Role
**Lead**, then **Apply filters**. Wait for **No memberships match these filters.**
Keep this tab as the baseline combined-filter report.
**Display:** `team-admin.ts:35–48`, then report `page.tsx:76–97`.

> “I am selecting Research and Lead and applying both filters. The result is
> empty and all counts are zero. This is the exact filter I will repeat after
> editing Casey. The team choices come from a query of the team table, ordered
> by name and ID, independent of matching memberships. That is why Research
> and Education are available even without assignments. Here the page maps
> those database rows into option elements. The role choices are fixed enum
> values; the team dropdown is the database-driven control.”

## 2:45–3:50 — INSERT, then READ persisted data

**Click:** M → **Demo Casey** → Research role dropdown → **Member** → adjacent
checkmark (**Save Demo Casey's Research role**). Wait for **Saved** and enabled
**Done**. Click **Done**, reload M, reopen Casey; show **Member** persisted.
In R, set Role **All roles**, retain Research, click **Apply filters**.
Show Casey and **1 / 1 / 0**. Run SQL readback below; retain joined_at output.

**Display:** `team-admin.ts:167–173`, then `86–121`.

> “In the current interface, clicking Casey opens the access drawer. I select
> Member for Research and save that individual assignment. Reloading and
> reopening the drawer still shows Member, which demonstrates a database read
> after the write. The Research report with all roles now contains Casey and
> counts one assignment, one distinct member, and zero leads. The independent
> SQL readback shows the stored member role and join timestamp.
>
> “The service inserts team_id, member_id, and role with Drizzle's parameterized
> query builder. This pair was absent, so the insert creates a row. The read
> service selects stored assignments for the editor; this is not only a change
> held in browser state.”

## 3:50–4:55 — UPDATE and the identical report after change

**Click:** M, Casey drawer → Research **Lead** → save checkmark → wait → **Done**.
R → Role **Lead**, Team remains Research → **Apply filters**, then browser refresh.
Show Casey and **1 / 1 / 1**. Run readback again; compare joined_at.
**Display:** `team-admin.ts:167–173`.

> “Now I change Casey's existing Research role from Member to Lead and save.
> I return to the same Research and Lead criteria used before the changes.
> Refreshing reads committed data: Casey now appears, and all three filtered
> counts are one. Before these changes the same report had no rows and zero
> counts. The data change explains the different result.
>
> “The update uses the conflict branch of the insert. When the composite key
> already exists, ON CONFLICT updates only role. It does not insert a duplicate
> and it does not overwrite joined_at. The SQL readback shows Lead with the
> same timestamp captured after the insert. This is the application's update
> path; there is no separate handwritten UPDATE endpoint.”

## 4:55–6:05 — DELETE and restored report

**Click:** M → Casey → Research **No access** → save checkmark → **Revoke access**
in confirmation → wait → **Done**. R → browser refresh, keeping Research + Lead.
Show **0 / 0 / 0**. Run readback (zero rows) and survivor query below. R →
**Reset filters** in the filter bar; show original **2 / 2 / 1** and baseline rows.
**Display:** `team-admin.ts:142–145`.

> “To delete this assignment I select No access, save, and confirm Revoke access.
> The UI sends none, which the route converts to null. This branch executes
> DELETE against team_membership with both key columns in the WHERE condition.
> It physically removes the association rather than archiving it.
>
> “Refreshing the Research and Lead report now returns zero again. The database
> query returns no Casey membership row, while the survivor query confirms that
> Casey's member and person records and the Research team still exist. Resetting
> the report restores the original two assignments and one lead. We have shown
> creation, a fresh read, a role update, and physical deletion, with the report
> responding to committed changes.”

## 6:05–7:25 — Report SQL joins, predicates, and aggregates

**Display:** `team-admin.ts:44–62`, then `63–81`. Point to each join, optional
predicate, count expression, and transaction setting.

> “The report starts from team_membership and inner joins member on person_id
> and team on team_id. The projection includes member name, team name, role,
> and join time, so the output explains an assignment using related records.
> The WHERE expression always excludes archived members. If a team was selected,
> it adds equality on team_id. If a role was selected, it adds equality on role.
> Both conditions are combined with AND. Empty selections omit those predicates.
> Filtering takes place in SQL, before results are rendered.
>
> “The aggregate query uses the same joins and predicates. COUNT counts matching
> assignments, COUNT DISTINCT member_id counts people, and a filtered count
> counts lead assignments. One person can have several team assignments, so
> assignment count and distinct-person count can differ. Ordering uses team
> name, member name, and member ID. Role options are read from the database team_role enum, including roles without current assignments. Rows, totals, and dropdown options run inside
> a read-only repeatable-read transaction so they use one consistent snapshot.
> A refreshed request starts a new snapshot and sees committed writes.”

## 7:25–8:25 — Request path and another filter

**Display:** route `8–40`, service `123–140`, report `10–18` and service `16–32`.
**Click:** R → Team **All teams**, Role **Member**, **Apply filters**. Expect
Avery only and **1 / 1 / 0**. Reset filters afterward.

> “The form posts to the membership route. It checks request origin and session,
> validates both UUIDs and the allowed role, then calls the service. The service
> rechecks administrator permission in the write transaction, locks the active
> target member, and verifies that the team exists. Ordinary members and
> leadership cannot use these administrative controls.
>
> “The report page is dynamic and calls the query service on each request.
> Report filters are validated too: malformed UUIDs, repeated filter parameters,
> unknown roles, and nonexistent teams are rejected rather than silently
> broadening the result. As another example, selecting all teams and Member
> returns only Avery, with one assignment and no leads. Resetting restores the
> baseline. An empty result is a valid report state, not a database error.”

## 8:25–9:30 — Verification and disclosure

**Show:** checklist verification record, then final unfiltered R. Pause long
enough to read the command results. Do not rerun builds during recording.

> “Preparation ran the existing PostgreSQL-backed tests using a separately
> guarded disposable test database: 107 tests passed across 22 files. Typecheck,
> lint, and the production build passed. The build has an existing warning from
> the ox and viem dependency chain. The browser rehearsal exercised the actual
> forms, refreshed reports, and database readbacks against synthetic demo data.
>
> “OpenAI Codex assisted with implementation, tests, local database tooling,
> browser and SQL verification, this script, the checklist, and repository cleanup.
> The generated work was checked with the test suite, typecheck, lint, build,
> and actual forms plus independent database reads. Official PostgreSQL and
> Drizzle documentation was checked for keys, queries, and upserts. My own
> contribution was [describe your actual design, implementation, or corrections].
> I personally verified the output by [describe your own review and changes].
> [Replace both brackets truthfully before recording; name any other AI tools.]
> This demonstration ends with Casey unassigned and the baseline report restored.
> No production data or deployment is involved.”

## Read-only SQL evidence

Run against **only** the marked demo database. Password here is synthetic.
Use the same first query after INSERT, UPDATE, and DELETE; preserve the first
output to compare exact joined_at values. The second query returns `1 / 1 / 1`
before and after deletion, proving the parent records survive.

```sh
PGPASSWORD=synthetic-demo-only /opt/homebrew/opt/postgresql@16/bin/psql \
  -X -h 127.0.0.1 -p 55483 -U bum_stage2_demo -d bum_stage2_demo \
  -v ON_ERROR_STOP=1 -c "
SELECT m.display_name, t.name, tm.role, tm.joined_at
FROM team_membership tm
JOIN member m ON m.person_id = tm.member_id
JOIN team t ON t.id = tm.team_id
WHERE tm.member_id = '34800000-0000-4000-8000-000000000004'
  AND t.slug = 'research';
SELECT
 (SELECT count(*) FROM person WHERE id = '34800000-0000-4000-8000-000000000004') AS person_rows,
 (SELECT count(*) FROM member WHERE person_id = '34800000-0000-4000-8000-000000000004') AS member_rows,
 (SELECT count(*) FROM team WHERE slug = 'research') AS team_rows;"
```

## Recovery and stopping

If results differ, stop the rehearsal and inspect the synthetic fixture state;
do not narrate expected results over contradictory evidence. Wait for saves to
finish before closing the drawer. Refresh R after writes rather than relying
on a background tab's previous rendering. If a session expires, sign in again
at localhost and return to the current step; do not grant access through SQL.

Leave the app and database running for recording. Later, stop the app with
Ctrl+C, then stop this specific cluster with:

```sh
/opt/homebrew/opt/postgresql@16/bin/pg_ctl \
  -D /private/tmp/bum-stage2-recording.xsxhOb/data stop
```

If restarting the same cluster, use the native startup recipe in
`docs/cs348-stage2.md` with this existing directory (do not rerun initdb), then
start `stage2:dev`. A fresh cluster gets different team UUIDs; dropdown selection
and slug-based SQL keep the sequence reproducible.
