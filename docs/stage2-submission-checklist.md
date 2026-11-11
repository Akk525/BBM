# Stage 2 submission checklist

Prepared November 11, 2026 for BoilerBlockchain Workspace. Companion:
[9:30 recording script](stage2-recording-script.md). No video has been recorded
or submitted by this preparation.

## Assignment authority and scope

- [x] Read `docs/cs348-stage2.md` and inspect the current implementation.
- [x] Read the actual assignment text supplied by the student November 11, 2026;
  recorded in [requirements and assessment](cs348-stage2-requirements.md).
- [x] Map every Stage 2 rubric item: 10% + 25% + 25% + 5% = **65% of the project
  grade**. This is the complete Stage 2 rubric, not missing Stage 2 marks.
- [x] Confirm the **5–15-minute** requirement; the 9:30 script target fits.
- [x] Confirm ERD is **not required**. Show tables, primary keys, foreign keys.
- [x] Read Stage 1 requirements 1 and 2 supplied by the student and compare them
  with the implemented feature. CRUD for every supporting table is unnecessary;
  the report includes matching rows and statistics with database-backed options.
- [x] Reassess table choice using Stage 1's **one main table** wording. The main
  record of team assignment administration is `team_membership`; role and join
  time belong to that record. It is directly created/edited/deleted through the
  UI. This reasonably fits the feature requirement, but association tables are
  not explicitly accepted or excluded by the course text.
- [ ] Optional TA clarification if certainty is needed: does a team assignment
  with composite key, role, and join timestamp qualify as the main table?
  This is the remaining rubric interpretation risk, not a demonstrated CRUD bug
  or a new approval step required by the assignment.

The mapping below covers all four Stage 2 rubric items in the supplied text.
Age/GPA ranges and course lists are examples; team/role filtering and a database
team dropdown satisfy their respective purposes. Stage 3's detailed indexing,
SQL-injection and isolation discussions and optional cloud deployment do not
need to be added to this Stage 2 demo. The AI policy applies to both stages.

## Rubric evidence map

| Stage 2 rubric item | Verification and precise evidence | Recording coverage | State |
| --- | --- | --- | --- |
| Database design (10%) | `db/schema/identity.ts:4–21`: person PK and member PK/FK, types, required fields, archival. `db/schema/organization.ts:13–47`: team enum, UUID PK, unique fields, membership composite PK and both FKs. Complete schema: `db/schema/index.ts` exports identity, auth, organization, CRM, workspace; full domain explanation in `docs/planning/domain-model.md`. Committed migrations applied successfully to a fresh PostgreSQL 16 cluster. | 0:40–1:55: display definitions, explain cardinality, uniqueness, defaults, referential integrity, and association-table choice. | Verified; no ERD needed |
| B — CREATE (part of CRUD, 25% total) | Browser granted Casey Research / Member. Independent SQL readback found exactly one row. `lib/authz/team-admin.ts:128–135`: insert/upsert. | 2:45–3:50: select Member and save; show INSERT and readback. | Verified |
| B — READ | Reloaded the member page and reopened Casey; persisted Member role remained. Research report showed Casey and counts 1/1/0. `lib/authz/team-admin.ts:82–100`; `app/admin/teams/team-access-table.tsx:269–286`. | 2:45–3:50: reload drawer, read report and SQL. | Verified |
| B — UPDATE | Browser changed Member → Lead. SQL confirmed one row with Lead and unchanged joined_at (`2026-11-11 12:18:28.415266-05` in this rehearsal). `lib/authz/team-admin.ts:128–135`: ON CONFLICT updates role. | 3:50–4:55: save Lead, rerun identical report, compare timestamp. | Verified |
| B — DELETE | Browser selected No access and confirmed Revoke access. SQL found zero Casey memberships, with person/member/Research parent counts each still 1. `lib/authz/team-admin.ts:121–126`: physical DELETE with both key predicates. | 4:55–6:05: revoke, show deletion branch, readback, restored report. | Verified |
| C — Filtered report (25%) | Real report joins membership → member → team, applies active-member/team/role predicates and SQL aggregates. `lib/authz/team-admin.ts:44–79`. Team-only, role-only, combined, empty and invalid filters verified through browser and/or integration tests. | 1:55–2:45 baseline; 6:05–7:25 SQL; 7:25–8:25 role-only example. | Verified |
| C — Report before/after changes | Same Research + Lead criteria: baseline 0/0/0 → after promotion 1/1/1 → after deletion 0/0/0. Unfiltered: 2/2/1 → 3/3/1 → 3/3/2 → 2/2/1. Each triple means assignments/distinct members/leads. | 1:55–6:05: preserve filters and refresh after commits. | Verified |
| D — Database-driven dropdown (5%) | `lib/authz/team-admin.ts:35–43` queries all teams, independent of matching rows. `app/admin/teams/report/page.tsx:83–105` renders teams.map into options. Browser shows Development, Education, Operations / Partnerships, Research. Integration test inserts a synthetic new team and verifies its returned/rendered option without changing code. | 1:55–2:45: open dropdown, explain independent DB query and page mapping; roles remain fixed enum choices. | Verified |

## Current verification record

All checks below were actually executed on November 11, 2026; earlier counts in
other repository documents are historical. Product code was not changed in this
preparation. No new feature, dependency, migration, or UI redesign was added.

- [x] `pnpm stage2:setup`: guarded markers verified, committed migrations applied
  to both new isolated databases, synthetic identities seeded.
- [x] `pnpm stage2:test`: **22 test files passed, 107 tests passed**. Uses the
  existing Vitest suite and real disposable PostgreSQL database. The wrapper
  supplies the explicit test URL required by the existing safety checks.
- [x] `pnpm typecheck`: passed.
- [x] `pnpm lint`: passed (139 files checked, no fixes applied).
- [x] `pnpm stage2:build`: passed; all 22 static pages generated and routes built.
  Nonfatal warning: critical dependency expression in the existing
  `ox/tempo/internal/virtualMasterPool.js`, imported through viem/auth verification.
- [x] Actual browser forms exercised login, grant, reload/read, promotion,
  confirmation/revocation, report refresh, filters, reset, and invalid-filter UI.
- [x] Independent psql readbacks confirmed insert, update, preserved join time,
  physical deletion, surviving parent records, and final totals.
- [x] Browser console check: **0 errors, 0 warnings** during this rehearsal.
- [x] Report viewport visually inspected at 1280×720: filters, counts, both
  baseline rows, and labels visible and readable.
- [x] `git diff --check`: passed; new documents also checked independently for
  trailing whitespace and missing final newline.

Relevant existing automated evidence:

- `tests/team-report.test.ts:58–80`: persisted CRUD and changing report.
- `tests/team-report.test.ts:82–104`: team/role/combined SQL counts; assignments
  versus distinct-member semantics with multi-team fixture.
- `tests/team-report.test.ts:106–121`: database insertion changes dropdown.
- `tests/team-report.test.ts:123–184`: archived exclusion, duplicate grants,
  absent deletes, no teams, invalid filters, empty results, database failure view.
- `tests/team-report.test.ts:186–200`: administrator-only access.
- `tests/team-admin.test.ts:76–192`: grant/promote/revoke and route permissions.

## Local recording handoff

- [x] Fresh temporary cluster, separate from any previous local cluster:
  `/private/tmp/bum-stage2-recording.xsxhOb/data`, port **55483**, loopback only.
- [x] Demo database `bum_stage2_demo` retains its safety marker. Tests use
  `bum_stage2_test`; no truncation of demo or production data.
- [x] App started with `pnpm stage2:dev --hostname 127.0.0.1 --port 3000` and
  left running. Use **http://localhost:3000/admin/teams/report** in the browser.
  Development login is intentional; a production server disables it.
- [x] Signed in as Demo Administrator, synthetic wallet identity only.
- [x] Final baseline restored: Avery / Development / Member; Blake /
  Operations / Partnerships / Lead; Casey no assignments; administrator no
  assignments. Report shows **2 assignments / 2 members / 1 lead**.
- [x] Script supplies exact clicks for the current access drawer, source line
  ranges, expected intermediate rows/counts, SQL readbacks, reset and recovery.
- [ ] Student opens/prepares a second member-editor tab and code bookmarks;
  checks that the app/database are still running immediately before capture.
- [ ] Student rehearses narration and action timing to fit 8–10 minutes.
  Timing is a script target, not a measured finished video duration.
- [ ] Student checks microphone and recording settings; records and reviews
  the video. These tasks are intentionally outstanding.

Verification snapshots/logs reside under ignored `.playwright-mcp/`; the final
report screenshot is `page-2026-11-11T17-21-23-423Z.png`. These are rehearsal
artifacts, not a video recording. Source ranges may move after later edits;
recheck bookmarks if source changes.

## Submission and academic review still required

- [x] Review supplied Stage 2 assignment and all four grading items.
- [ ] Student reviews and can personally explain keys, relationships, bound
  parameters, upsert update, physical deletion, join/filter/aggregate SQL, and
  dynamic options. Do not read an untrue review claim from the script.
- [x] Update the **AI Usage** section and script to name Codex, assisted tasks,
  verification commands, browser/SQL reads, and official technical references.
- [ ] Student adds any other AI tools, describes their own contribution and
  actual review/modifications, and discusses all three disclosure points in the
  recording. Generated work must be understood; disclosure alone is insufficient.
- [x] Confirm Stage 2 date **November 11, 2026** and demo length **5–15 minutes**.
- [ ] Verify upload destination, deadline time/time zone, file naming/format,
  video access permissions, group details and how to submit the database design
  in the course system; the supplied text does not specify these logistics.
- [ ] Record the video and inspect audio, source text legibility, every CRUD
  operation, report before/after, dropdown evidence, duration, and private-data
  exclusion. Avoid real wallets, identities, secrets, and unrelated windows.
- [ ] Submit the required artifacts and verify the course system receipt.

No push, deployment, production data change, or video recording/submission is
part of this preparation. Existing source, migrations and design evidence are
preserved. Repository cleanup adds navigation docs and grouped ignore rules;
it does not change application behavior.

Repository cleanup verification: `pnpm lint`, `git diff --check`, new-document
whitespace checks, and relative documentation links passed. Ignore patterns were
checked against generated/cache/secret paths and safe environment examples; no
tracked files are newly ignored. Removed only empty `.pnpm-store/` and
`.claude/worktrees/` directory trees. Kept active build/dependency directories,
synthetic rehearsal logs, all source, migrations, lockfiles, and curated images.
The live report was reopened after cleanup and still showed the restored baseline.
