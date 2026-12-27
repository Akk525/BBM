# Slice 05 · Member progression and institutional history

Status: **reviewed, corrected (`7aab9d4`) and merged to `main`.** Baseline: accepted Cycle 01 `14cd018`. Design:
[`docs/superpowers/specs/2026-12-06-slice05-member-progression-design.md`](superpowers/specs/2026-12-06-slice05-member-progression-design.md)
(`791c008`).

## 1. Summary

BoilerBlockchain Workspace now records who held which vertical, project and organizational
position, and when. It records this without changing how access works.

- **Typed history.** Vertical and project membership periods, with nested role periods. Every
  boundary carries an explicit precision: an exact instant, a day, a semester, or unknown. The
  database rejects definite overlaps and accepts overlaps that are only possible.
- **Transactional capture.** All six live membership writers capture history inside their own
  transaction. Live tables stay authoritative. History never grants access.
- **Administrator backfill and correction.** Manual periods must have ended. Corrections are
  limited for rows backed by live access. Deleting a record entered in error keeps an audit trail.
- **Position catalog and appointments.** Each appointment snapshots its title. Seat limits can be
  configured, and current seats are enforced under a position lock. Archived positions keep their
  appointments.
- **Lifecycle and cohort.** Lifecycle stages (new, active, inactive, alumni) are validated as a
  totally ordered sequence. Cohort and expected graduation are stored as semester pairs. Lifecycle
  never changes access, and graduation never implies alumni.
- **Account archival.** Archival revokes sessions in the same transaction, which together with the
  existing SIWE verifier blocks sign-in. It is serialized by a shared administrator-set advisory
  lock that preserves the last-administrator invariant.
- **Administrator access review.** It lists unarchived accounts whose latest stage is inactive or
  alumni. Nothing changes automatically.
- **Interface.** Member directory (Current members / All people), member profiles, position list
  and history, Administration › Positions, and Administration › Access review.
- **Migration 0013.** Adds btree_gist, five enums, four IMMUTABLE temporal functions, eight tables
  and five exclusion constraints. It backfills history from live memberships.

Out of scope: rankings, performance scoring, alumni portals or alumni authentication, employer
tracking and MCP functionality.

## 2. Relational model

| Table | Purpose | Key constraints |
| --- | --- | --- |
| `team_membership_period` | A member's tenure in a vertical | `unique(id, member_id, team_id)`; partial unique ongoing `(member_id, team_id)`; exclusion on `(member_id, team_id, certain_span)` |
| `team_role_period` | Role within one tenure | Composite FK `(membership_period_id, member_id, team_id)` → parent; partial unique ongoing per parent; exclusion |
| `project_membership_period` / `project_role_period` | Same structure for projects | Same structure |
| `position` | Catalog entry | Unique `lower(title)` among unarchived; `seat_limit` null (unlimited) or > 0; optional `team_id` |
| `position_appointment` | Holder of a position | `title_at_appointment` snapshot; `source = 'manual'`; partial unique ongoing `(member_id, position_id)`; exclusion |
| `member_lifecycle_transition` | Stage from an effective date | Precision is `day` or `semester` only; `source = 'manual'`; `recorded_by` not null |
| `member_profile` | Cohort and expected graduation | Each `(year, season)` pair is both-or-neither |

Every history row has these columns:

- `start_*` and `end_*`, plus `end_state` (`ongoing` or `ended`).
- `source`: `live`, `migration` or `manual`.
- `recorded_by` and `recorded_at`.
- `corrected_by` and `corrected_at`.
- A generated `certain_span`.

CHECK constraints enforce three rules:

- Boundary shape: only the columns for the chosen precision are populated.
- An ongoing row has no end columns.
- `start <= end` where it is decidable.

Instant precision is allowed only for `live` rows, and `manual` rows require `recorded_by`.

History foreign keys to `member`, `team`, `project` and `position` are restrictive. Verticals and
projects are permanent or archived, never deleted by the application, so history survives every
supported lifecycle.

## 3. Temporal semantics

**Boundaries.** `lower(b)` is the earliest instant a boundary can denote and `upper(b)` is the
latest. For an instant both equal the instant. A day spans [local midnight, next local midnight).
A semester spans its window. An unknown boundary has neither.

**Semester windows.** These are internal conventions, interpreted in America/Indiana/Indianapolis.
They are not Purdue calendar dates.

| Semester | Window |
| --- | --- |
| Spring | Jan 1 – Jun 1 |
| Summer | Jun 1 – Aug 16 |
| Fall | Aug 16 – Jan 1 |

They are defined once in `lib/progression/terms.ts` and mirrored in the SQL functions. The TS/SQL
parity test checks 14 boundaries × 15 ends, including DST transitions and local midnights.

**Certain core** = `[upper(start), lower(end))`. This answers safeguard 1:

- If the start is unknown, or the period ended with an unknown date, the core is **NULL**. Such a
  row is excluded from the exclusion constraint and from definite seat occupancy. An unknown date
  never becomes an unbounded range.
- An **ongoing** period, and only an ongoing period, has an unbounded upper core: it is known to
  continue.
- If `upper(start) >= lower(end)`, the core is **`'empty'`**. For example, Fall 2025 – Spring 2026
  has no instant it certainly covers. An empty range overlaps nothing.

**Relations between two intervals.**

| Relation | Meaning | Treatment |
| --- | --- | --- |
| Definite | The cores overlap | Rejected |
| Uncertain | Only the outer ranges overlap | Accepted, and labelled in position history |
| Undetermined | A needed boundary is unknown | Accepted |
| Disjoint | No overlap is possible | Accepted |

Outer ranges are computed in TS only, for labels.

**Precision is never conflated.**

- Instants appear only in live capture.
- Manual input accepts day, semester or unknown. Lifecycle accepts only day or semester.
- Ordering uses `definitelyBefore(a, b) ⇔ upper(a) <= lower(b)`.
- Two lifecycle entries that are not definitely ordered are rejected with "Enter a more precise
  date". The interface never fabricates or defaults a date.

**Same-day changes.** Live capture computes one effective timestamp in SQL after the rows are
locked: `greatest(clock_timestamp(), max(open start) + 1µs)`. It is passed as text so microsecond
precision survives. The same value closes the predecessor and opens the successor (safeguard 3).
Five role changes within a second produce five contiguous periods with no zero-length intervals.

**Immutable functions and time zones (safeguard 2).** These functions compute `certain_span` as a
generated column, so they are declared `IMMUTABLE`:

- `progression_lower`
- `progression_upper`
- `progression_certain_core`
- `progression_consistent`

They call `timezone('America/Indiana/Indianapolis', …)`. PostgreSQL marks that function immutable
(`provolatile = 'i'`), but its result depends on the server's tzdata. The implications:

- If a tzdata update changes Indianapolis offsets for dates already stored, existing
  `certain_span` values do not recompute. They would differ from what the functions now return.
- Recompute procedure: in a maintenance transaction, run
  `UPDATE <table> SET start_precision = start_precision` on each of the five tables to force
  regeneration. Then validate with `SELECT … WHERE certain_span IS DISTINCT FROM
  progression_certain_core(…)`, which should return no rows.
- If recomputation creates a definite overlap, the update fails on the exclusion constraint. Resolve
  it with an administrator correction before retrying.
- Indianapolis has observed US Eastern rules since 2006. A retroactive change is unlikely but not
  impossible.
- The functions use a literal zone name, never the session `TimeZone`, so connection settings
  cannot affect them.

## 4. Authorization matrix

All rules are enforced in `lib/progression` services through `lib/authz/progression.ts`. Pages and
actions only call services.

| Capability | Administrator | Leadership | Self | Other active member (incl. Ops lead) | Archived or unknown |
| --- | --- | --- | --- | --- | --- |
| Directory: Current members / All people | ✓ | ✓ | ✓ | ✓ | ✗ |
| Positions, appointments, vertical history | ✓ | ✓ | ✓ | ✓ | ✗ |
| Project history | Readable projects | Readable projects | Readable projects | Readable projects | ✗ |
| Lifecycle, cohort, graduation (`personal`) | ✓ | ✓ | ✓ | omitted | ✗ |
| Lifecycle filter | ✓ | ✓ | ✗ (rejected) | ✗ (rejected) | ✗ |
| Account section, access review, archival | ✓ | ✗ | ✗ | ✗ | ✗ |
| Record, correct or delete history; positions; lifecycle; profile | ✓ | ✗ | ✗ | ✗ | ✗ |

How the matrix is applied:

- **Restricted sections are omitted, not nulled.** The `personal` and `account` keys are absent.
  Directory rows have identical fields in both views and never expose archival, lifecycle or
  reasons.
- **Project history is filtered by `scopeReadableProjects`**, evaluated in the same repeatable-read,
  read-only snapshot as the rows and the principal. A hidden project contributes no rows, names,
  IDs or counts. The snapshot test revokes a grant mid-read and shows the read stays consistent.
- **Unauthorized parameters are rejected before any filtering, sorting or counting.** This covers a
  lifecycle filter from a member, an unknown vertical ID and an invalid view. They return
  `ProgressionFilterError`, which the directory renders as "This filter is not available" with no
  rows.
- **Selector choices go only to administrators** (`getProgressionChoices`).
- **Archived members stay discoverable (safeguard 4)** through All people, their profile and
  position histories. They never appear in Current members or among current holders.
- **History grants nothing.** Appointments and periods are never consulted by the policies.

**Audit visibility classes (safeguard 5).** Classes are derived only from the stored
`(subject_type, verb)` by `progressionAuditClass`:

| Class | Stored rows |
| --- | --- |
| organizational | `member` + `history.team.*` or `history.appointment.*`; `position` + `position.*` |
| project | `project` + `history.project.*`; also needs current project readability |
| personal | `member` + `personal.lifecycle.*` or `personal.profile.*` |
| administrative | `member` + `account.*`; any unknown or mismatched progression verb (fails closed) |

What goes into the payloads:

- **Included:** canonical IDs and boundary codes such as `semester:2024-fall` or `unknown`. Each
  correction records the previous and next boundary codes and sets `corrected_*` on the row.
- **Excluded:** position titles (only the field name `title` is listed), profile values (field
  names only), and any wallet, reason or free-text data.

No existing activity projection surfaces these rows. The only readers are the CRM feeds, which
filter by organization or opportunity. Any future feed must apply the class audience and project
readability.

## 5. Capture inventory

| # | Writer | File | Capture |
| --- | --- | --- | --- |
| 1 | `saveProject` (lead insert) | `lib/workspace/service.ts` | Opens the project period and lead role |
| 2 | `setProjectMember` (removal) | `lib/workspace/service.ts` | Closes the role and period |
| 3 | `setProjectMember` (add or role change) | `lib/workspace/service.ts` | Opens, or closes and opens the role |
| 4 | `setTeamAccess` (removal, Stage 2 route) | `lib/authz/team-admin.ts` | Closes the role and period; audits `history.team.membership_changed` |
| 5 | `setTeamAccess` (add or role change) | `lib/authz/team-admin.ts` | Opens, or switches the role |
| 6 | Stage 2 seed | `lib/testing/stage2-fixture.ts` via `scripts/stage2-seed.ts` | Captures inserted rows; actor null, which is allowed for `live` |

Capture rules:

- A no-op (previous = next) writes nothing.
- A live row with no ongoing period self-heals: a period opens with an **unknown** start, never a
  fabricated one.
- A failure in capture rolls back the membership write. This is tested with an injected failure.
- `tests/progression-capture.test.ts` asserts that live rows and ongoing periods correspond one to
  one after every writer. The real Stage 2 POST route is exercised too.

## 6. Lock hierarchy

Order (safeguard 6, as amended by the corrective review): **projects (by ID) → position → members
(by ID) → history rows → mutation and audit → administrator-set advisory lock.** The protocol is
documented in `lib/progression/locks.ts`. This section originally listed the advisory lock first.

- **The administrator-set lock** is `pg_advisory_xact_lock(0x42554d41444d494e)`. A transaction
  holding it never waits for a row.
- **Archival and permission changes** lock member rows first, then take the **exclusive** form, then
  re-resolve the actor, check the last administrator, write and audit.
- **Other history writes** take the **shared** form last and re-resolve the actor before commit.
- **Manual history:** an unlocked administrator screen, then the project lock (project scope), then
  the member lock, then the history rows, then the administrator re-check at commit.
- **Appointments:** position, then member, then appointments.
- **Live writers keep their Cycle 01 order** (project first, then member). Capture locks only
  history rows after that.

Contention tests queue competitors behind a held lock and release them together:

| Contention | Result |
| --- | --- |
| Last-seat race | Exactly one winner |
| Overlapping manual periods | Exactly one winner |
| Live role change vs. start correction on the same period | Both succeed; invariant holds |
| Project removal vs. manual project period | No deadlock |
| Archival vs. project membership change | 5 rounds, no deadlock |
| Concurrent archival of the final two administrators | Both queued on the advisory lock; exactly one succeeds; one administrator remains |
| Archival vs. simulated demotion using the shared helper | 10 rounds; always exactly one administrator |

## 7. Migration and extension

- **`0013_member_progression`** is generated by drizzle-kit 0.30 and then hand-edited. Its journal
  entry is idx 13, and the snapshot `prevId` is the 0012 id.
- **Accepted migrations are untouched.** Files 0000–0012 and their snapshots are byte-identical to
  `14cd018`. The test pins the 0012 hash
  `4e122252a4153ceb12e917a1aa26cb5654871b675cee2f1c2edd94a8d907b076`.
- **Prelude, in this order:**
  1. `CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public`. It is unquoted so replay
     schemas resolve it.
  2. The enums.
  3. The four functions, with schema-qualified references.
- **Appended:** five `EXCLUDE USING gist (member_id WITH =, <scope> WITH =, certain_span WITH &&)
  WHERE (certain_span IS NOT NULL)` constraints.
- **Backfill:**
  - Each `team_membership` and `project_membership` row becomes an ongoing period. Its start is
    the local **day** of `joined_at`, with source `migration`.
  - Each role becomes an ongoing role period with an **unknown** start. Role start dates were never
    recorded, so none is invented.
- **Drift:** `pnpm worktree generate` reports "No schema changes, nothing to migrate".
- **Extension support, verified locally:**
  - btree_gist 1.7 is `trusted`.
  - `gist_uuid_ops` and `gist_enum_ops` exist.
  - The worktree database owners are non-superusers and can create it.
- **Deployment prerequisite, not verified:** the managed PostgreSQL target must allow `btree_gist`
  for the migrating role. It must be version 13 or later, or allow-listed. Confirm this before
  deploying 0013.

## 8. Commands and actual results

All commands ran in `BUM-claude-slice-04` with the `claude` profile (ports 3004 and 55485). The
earlier provisional Slice 04 databases were archived, not deleted, to
`~/.local/share/boilerblockchain-worktrees/claude-slice04-provisional-archive-20261206`. Fresh
databases were then provisioned. Stage 2 artifacts and databases (port 55483) were not touched.

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Pass, no output |
| `pnpm lint` | Pass: "Checked 236 files … No fixes applied" |
| `git diff --check` | Clean |
| `pnpm worktree test` | **49 files, 282 tests passed** |
| `WORKSPACE_EXTENDED_ACCEPTANCE=1 ACC_ITER=100 pnpm worktree test .acceptance.ts` | **2 files, 11 tests passed** (100 iterations each) |
| Contention and archival suites, repeated 3× | 11/11 each run |
| `pnpm worktree build` | Pass. Only the pre-existing `ox`/viem "Critical dependency" warning. New routes: `/members`, `/members/[memberId]`, `/members/positions`, `/members/positions/[positionId]`, `/admin/positions`, `/admin/access-review` |
| `pnpm worktree replay` | "Fresh database replay passed: 14 migrations, 39 public tables" |
| `pnpm worktree migrate` | Pass |
| `pnpm worktree generate` | "No schema changes, nothing to migrate" |
| Byte-compare of `db/migrations` 0000–0012 against `14cd018` | Identical. Only the journal gains the idx 13 entry |

Slice 05 suites:

| Suite | Tests | Covers |
| --- | --- | --- |
| `progression-temporal` | 7 | TS/SQL parity matrix, DST and midnight, relations, DB constraints |
| `progression-migrations` | 3 | Fresh replay; populated 0012→0013 upgrade preserving every pre-existing row; backfill; constraints; extension; ancestry; pinned hash |
| `progression-capture` | 8 | All six writers, the real Stage 2 route, same-second changes, rollback, repeat membership, seed idempotency, self-heal |
| `progression-commands` | 13 | Administrator-only commands; definite vs. uncertain overlap; containment; correction limits; delete-in-error traceability; live tables untouched; seats, renames, unlimited, archived positions; lifecycle ordering, reactivation, ambiguity, re-validation; profile pairs; audit classes |
| `progression-archival` | 6 | Transactional session revocation; archived-wallet SIWE rejection (403, no session); identity and history preserved; audit-failure rollback; last administrator; two-administrator race; demotion race; access review |
| `progression-read` | 5 | Persona matrix with serialized-field leakage checks; archived and unknown viewers; current vs. all; lifecycle filter rejection; same-snapshot authorization |
| `progression-concurrency` | 5 | Queued contention (§6) |
| `progression-surfaces` | 6 | Rendered pages per persona; filter rejection; admin-only pages; server action origin, permission and rule errors |

Two existing tests were adjusted; no assertions were weakened:

- **`a6-migrations`** now measures the 31 accepted tables at the 0012 boundary, then asserts
  `31 + 8` after 0013.
- **`team-report`**: the empty-catalog fixture clears history rows before deleting verticals,
  because history references verticals restrictively and the application never deletes them.

**Browser checks** used the guarded dev app on 127.0.0.1:3004 with system Chrome driven by
Playwright, against synthetic personas and sessions in this worktree's demo database. All 34 checks
passed with no failures:

| Area | Result |
| --- | --- |
| Persona matrix on a profile (admin, leadership, self, plain member) | Restricted project name and ID appear only where readable; personal section and admin controls as in §4 |
| Directory views | Current excludes the archived member; All people includes them |
| Lifecycle filter | Absent for members; a forged `?lifecycle=` is rejected with no rows; leadership's filter applies |
| Position history | Shows the archived holder |
| Admin pages for members and leadership | The not-found view renders with no data. The HTTP status is a streamed 200 because of `loading.tsx`, identical to the existing `/admin/teams` |
| Themes and widths | Light and dark at 1440 and 390; no horizontal overflow at 320, 390, 768, 1024 or 1440 |
| Keyboard | Enter opens "Add lifecycle stage" and focus lands on the first field; Tab reaches precision; semester fields appear on selection; no "Not known" for lifecycle; Escape restores focus to the trigger |
| Real submission | An ambiguous Spring 2024 entry shows "This date cannot be ordered against another lifecycle change. Enter a more precise date." in the dialog |

Afterwards the synthetic browser sessions were deleted and the dev server stopped.

## 9. Screenshots

- [Administrator profile, light](design-review/slice05-admin-profile-light.png) ·
  [dark](design-review/slice05-admin-profile-dark.png) ·
  [light mobile](design-review/slice05-admin-profile-light-mobile.png) ·
  [dark mobile](design-review/slice05-admin-profile-dark-mobile.png)
- [Member's view of the same profile](design-review/slice05-member-profile-light.png): no restricted
  project, no lifecycle · [dark mobile](design-review/slice05-member-profile-dark-mobile.png)
- [All people](design-review/slice05-all-people-light.png) ·
  [dark mobile](design-review/slice05-all-people-dark-mobile.png)
- [Position history, leadership](design-review/slice05-position-history-light.png) ·
  [dark mobile](design-review/slice05-position-history-dark-mobile.png)
- [Administration › Positions](design-review/slice05-admin-positions-light.png) ·
  [dark mobile](design-review/slice05-admin-positions-dark-mobile.png)
- [Administration › Access review](design-review/slice05-access-review-light.png) ·
  [dark mobile](design-review/slice05-access-review-dark-mobile.png)

## 10. Limitations and deferred work

**Rules the database cannot enforce,** handled in services under locks and tested:

- Role containment within the parent's boundaries.
- Lifecycle total ordering.
- Seat limits.
- Correction limits for live-backed rows.
- Delete-in-error only for manual rows.

**Out of scope for this slice:**

- **Promotion and demotion of `org_permission`** have no UI in this slice. They were added later
  under [ADR 0005](planning/adr/0005-permission-administration.md). Any future writer must
  call `lockAdministratorSet` first. The simulated demotion test shows the pattern.
- **Archived accounts are not restored.** Reactivating an account is deferred. Lifecycle
  reactivation is supported and independent of it.
- **Alumni authentication and profiles** are roadmap item 12. Search, exports and activity feeds
  are roadmap item 7 and must apply §4 and the audit classes.

**Behaviour to be aware of:**

- **Backfilled vertical and project periods start on the local day of `joined_at`.** For data
  seeded on install, that is the install date. Administrators can correct these rows because they
  are `migration` source with day precision.
- **Uncertain overlaps in position history** are labelled. They are not resolved automatically.
- **Next.js streams a 200 status** before `notFound()` on routes with `loading.tsx`. This is
  pre-existing behaviour, and no data is rendered.
- **Managed-Postgres `btree_gist` availability** is an unverified deployment prerequisite (§7).

**Verification gaps:**

- Browser checks used synthetic sessions inserted into the database rather than a live wallet
  signature. Archived-wallet rejection is covered by the SIWE handler test.
- Verification against the combined application beyond this branch is left to the integration
  review.

## 11. Changed files

**Schema and migration**

- `db/schema/progression.ts` (new)
- `db/schema/index.ts`
- `db/migrations/0013_member_progression.sql` (new)
- `db/migrations/meta/0013_snapshot.json` (new)
- `db/migrations/meta/_journal.json`

**Domain**

- `lib/progression/`, all new:
  - `terms.ts`, `temporal.ts`, `errors.ts`, `capture.ts`, `audit.ts`, `locks.ts`, `rows.ts`
  - `history.ts`, `positions.ts`, `lifecycle.ts`, `archival.ts`, `read.ts`
- `lib/authz/progression.ts` (new)
- `lib/testing/stage2-fixture.ts` (new)

**Existing writers and shared services**

- `lib/authz/team-admin.ts`: capture and audit
- `lib/workspace/service.ts`: capture in `saveProject` and `setProjectMember`
- `lib/workspace/audit.ts`: `member` and `position` subject types
- `lib/auth/session.ts`: `revokeAllForMemberTx`
- `scripts/stage2-seed.ts`: transactional fixture; guards unchanged

**Interface**

- `app/progression-actions.ts` (new)
- `app/components/boundary-field.tsx` (new)
- `app/components/progression-forms.tsx` (new)
- `app/members/**`, `app/admin/positions/**`, `app/admin/access-review/**` (new pages, with
  loading and error boundaries)
- `app/admin/teams/administration-nav.tsx`
- `app/components/app-shell.tsx`: Members nav item and breadcrumbs
- `app/workspace-design.css`: scoped Slice 05 styles

**Tests**

- New: `tests/helpers/progression.ts` and `tests/progression-*.test.ts` (8 suites)
- Adjusted: `tests/acceptance/a6-migrations.test.ts`, `tests/team-report.test.ts`

**Docs**

- This report
- `docs/design-review/slice05-*.png` (14 files)
- `docs/superpowers/plans/2026-12-06-slice05-member-progression.md`

**Shared-surface changes for integration review:**

- Schema exports
- The audit subject type
- `team-admin` and workspace service writers
- Session helper
- Navigation
- Global CSS
- The migration journal

There are no cross-branch dependencies beyond the accepted `14cd018` baseline.

## 12. Final commit SHA

Implementation commit: **`cc13facaff46d66058bb19c2f6897c0bfb69df80`** (`cc13fac`) on
`feat/slice-05-member-progression`, parent `791c008` (design), baseline `14cd018`. This SHA is
recorded by a documentation-only follow-up commit. Not merged, pushed or deployed.

## 13. Corrective review fixes (verified 2026-12-11)

Independent review rejected the provisional `0013` recorded in §12. The corrective changes:

- **Migration `0013` amended before promotion.** It refuses to run on a database holding the
  provisional tables (restore a 0012 database first). It adds `end_source` to the four period
  tables, so a migrated period can carry a live-captured instant end, and instant range checks
  (1900–9000) on every instant column.
- **Microsecond instants.** `lib/progression/instant.ts` keeps PostgreSQL's microsecond precision
  across reads, writes and comparisons; `db/client.ts` registers the parser for `timestamptz`.
- **Administrator-set lock.** `lib/authz/administrator-set.ts` holds the shared/exclusive advisory
  lock protocol. Writers that capture history, including `setTeamAccess`, reconfirm administrator
  authority at commit time.
- **Reviewer probes.** `tests/review-slice05.test.ts` and `tests/review-slice05-upgrade.test.ts`
  are kept as written by the reviewer and excluded from Biome formatting.

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Pass |
| `pnpm lint` | Pass: "Checked 238 files … No fixes applied" |
| `pnpm worktree replay` | "Fresh database replay passed: 14 migrations, 39 public tables" |
| `pnpm worktree generate` | "No schema changes, nothing to migrate" |
| `pnpm worktree test` | **51 files, 295 tests passed** |
| `WORKSPACE_EXTENDED_ACCEPTANCE=1 ACC_ITER=100 pnpm worktree test .acceptance.ts` | 2 files, 11 tests passed |
| `pnpm worktree build` | Pass; only the pre-existing `ox`/viem warning |
| `pnpm worktree migrate` | **Refused by the guard on the `claude` demo database**, which still holds the provisional `0013`. The disposable test database already carries the corrected schema. The demo database must be rebuilt from 0012 before `pnpm worktree dev` is used. |
