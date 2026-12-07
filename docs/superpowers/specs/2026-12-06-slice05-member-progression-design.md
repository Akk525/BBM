# Slice 05 · Member progression and institutional history: design

> Status: **approved** 2026-12-06 (four sections plus clarification rounds), roadmap item 4.
> Baseline: `14cd018` (Cycle 01 promoted to `develop`, `main`, `origin/main`).
> Branch: `feat/slice-05-member-progression` in the Claude worktree (ports 3004 / 55485).
> Migration: final `0013`, generated from the accepted `0012` snapshot.
> This is the maintained specification. The implementation report is
> `docs/slice05-member-progression.md`.

## 1. Purpose and scope

Members graduate and leadership rotates each year. Today, removing a vertical or project
membership physically deletes its row, so the record that someone served in a vertical, led a
project or held the presidency disappears. Slice 05 adds durable, typed and authorized history:

- Vertical membership periods, with nested vertical role periods.
- Project membership periods, with nested project role periods.
- A canonical leadership **position** catalog and historical **appointments**.
- Descriptive member **lifecycle** transitions (`new`, `active`, `inactive`, `alumni`).
- Member **cohort** (joining semester) and **expected graduation** metadata.
- Transactional history capture from every supported membership writer.
- Administrator backfill and correction of historical records.
- A member directory (current and historical discovery), member profiles and position history.
- An explicit account archival command with transactional session revocation.
- An administrator access review.

Out of scope: departure reasons, performance assessments, contribution rankings or ladders,
alumni sign-in or portals (roadmap item 12), employer tracking, handover workflows (roadmap
item 8), MCP, search and export surfaces, and activity-feed UI.

### Invariants

1. `team_membership` and `project_membership` stay **authoritative for current access**. Their
   physical-delete behaviour, including the Stage 2 add, edit and delete flow, is preserved.
2. History, appointments, lifecycle and cohort **never grant, revoke or imply access**.
   Organizational titles stay distinct from `member.org_permission`. Lifecycle stage is never
   inferred from archival, permissions or graduation dates, and never changes access.
3. No dates are fabricated. Unknown stays unknown. Semester precision is never turned into an
   exact date.

## 2. Temporal model

### 2.1 Boundary representation

Every start and end is one **boundary**:

| Column | Meaning |
| --- | --- |
| `*_precision` | `boundary_precision` enum: `instant`, `day`, `semester`, `unknown` |
| `*_at` (timestamptz) | Set only for `instant` (live capture, exact effective timestamp) |
| `*_date` (date) | Set only for `day` |
| `*_year` (smallint), `*_season` (`academic_season`: `spring`, `summer`, `fall`) | Set only for `semester` |

Each interval also has `end_state` (`period_end_state`: `ongoing` or `ended`). When `ongoing`,
every end column is NULL. When `ended`, the end has a precision, which may be `unknown`. "Ended,
date unknown" is therefore distinct from "ongoing". CHECK constraints enforce the column
combinations, and years must fall between 1990 and 2100.

Lifecycle transitions use one boundary called `effective`, which must be `day` or `semester`.
Appointments and periods may use any precision, but `instant` is written only by live capture.

### 2.2 Central semester convention

`lib/progression/terms.ts` and the matching SQL functions are the single source of the comparison
windows:

| Season | Window (America/Indiana/Indianapolis) |
| --- | --- |
| spring | Jan 1 00:00 to Jun 1 00:00 |
| summer | Jun 1 00:00 to Aug 16 00:00 |
| fall | Aug 16 00:00 to Jan 1 00:00 of the next year |

These are **internal validation conventions, not Purdue academic calendar dates**. They are
never stored as boundary values and never displayed. The UI renders "Fall 2024". A `day` boundary
means "some moment during that local calendar day". An `instant` is exact.

### 2.3 Earliest and latest possible moments

For a boundary `b`:

- `lower(b)`: earliest possible moment. Instant: `at`. Day: local midnight starting the day.
  Semester: window start. Unknown: NULL.
- `upper(b)`: latest possible moment, exclusive. Instant: `at`. Day: next local midnight.
  Semester: window end. Unknown: NULL.

Intervals are half-open `[start, end)`.

### 2.4 Certain core and outer range

For an interval with start `s` and end `e`:

- **Certain core** = `[upper(s), lower(e))`: the moments that are definitely inside the interval.
  When `e` is `ongoing`, the upper end is `+infinity`, because the tenure really is open-ended.
  If `s` is unknown, or `e` is ended with unknown precision, the core is **NULL**. If
  `upper(s) >= lower(e)`, the core is the **empty range**. It is never constructed as an
  inverted range, and unknown values never become infinite bounds.
- **Outer range** = `[lower(s), upper(e))`: every moment that might be inside. It is computed in
  TypeScript for the read model only. When any needed boundary is unknown it is undetermined, not
  infinite.

Relations between two intervals in the same scope:

| Relation | Condition | Result |
| --- | --- | --- |
| Definite overlap | Both cores non-null and `core₁ && core₂` | Rejected by the DB exclusion constraint and by services |
| Uncertain overlap | Not definite, both outer ranges determinable and overlapping | Allowed, labelled "uncertain" in read models |
| Undetermined | A needed boundary is unknown | Allowed, labelled "dates incomplete" |
| Disjoint | Outer ranges determinable and not overlapping | Allowed |

**Contradiction check (CHECK constraint).** When both `lower(s)` and `upper(e)` are known,
`lower(s) < upper(e)` must hold. An end that is definitely before its start is rejected. For two
instants this means `end > start`, so zero-length intervals cannot exist.

### 2.5 PostgreSQL implementation

The migration creates `IMMUTABLE` SQL functions `progression_lower(...)`, `progression_upper(...)`
and `progression_certain_core(...)`, mirrored exactly by `lib/progression/temporal.ts`. Each
period table has a stored generated column, `certain_span tstzrange`, set to
`progression_certain_core(...)`. A parity test evaluates the TypeScript and SQL functions on a
matrix of every precision combination, same-day changes, local-midnight edges and both DST
transitions, and requires identical results.

**Immutability caveat.** These functions call `timezone('America/Indiana/Indianapolis', …)` and
are declared `IMMUTABLE` so they can back generated columns and exclusion constraints. A fixed
zone name does not make them truly immutable. A future tzdata change to Indiana's rules would
change the result for affected dates, and stored `certain_span` values would then be stale.
Procedure on a tzdata change affecting this zone: run `UPDATE <table> SET start_precision =
start_precision` on each period table to force regeneration, run the exclusion validation query
in the implementation report, and resolve any new conflicts manually. Instant boundaries are
unaffected.

### 2.6 Integrity rules and where they live

| Rule | Enforcement |
| --- | --- |
| Column consistency per precision; contradiction check; year range | CHECK constraints |
| No definite overlap of membership periods per (member, vertical) and per (member, project) | `EXCLUDE USING gist (member_id WITH =, team_id WITH =, certain_span WITH &&)`, and the project equivalent |
| No definite overlap of role periods per (member, scope) | Role periods carry the denormalized `member_id` and scope ID, plus an exclusion constraint |
| Role period matches its parent's member and scope | Composite FK `(membership_period_id, member_id, team_id)` → parent `UNIQUE (id, member_id, team_id)`, and the project equivalent |
| No definite overlap of appointments per (member, position) | Exclusion constraint |
| At most one ongoing membership period per (member, scope), one ongoing role period per membership period, one ongoing appointment per (member, position) | Partial unique indexes `WHERE end_state = 'ongoing'` |
| Role period lies within its parent's known boundaries (not definitely before the parent's start or after its end); ongoing role requires ongoing parent | Service, under §5 locks |
| Ongoing membership and role periods correspond exactly to live membership rows and roles | Capture service plus a maintained invariant test |
| Seat limits | Service, under the position lock |
| Lifecycle neighbour validity and ordering | Service, under the member lock |
| Manual membership and role periods are never `ongoing` (only live membership is current) | CHECK: `source <> 'manual' OR end_state = 'ended'` |

## 3. Relational model

All IDs are UUIDs. Every row has `source` (`history_source`: `live`, `migration`, `manual`),
`recorded_by` (FK member, NULL for migration rows), `recorded_at`, and nullable `corrected_by` and
`corrected_at`. Original `source`, `recorded_by` and `recorded_at` never change. A correction sets
only `corrected_*`. All FKs use restrictive delete behaviour.

| Table | Columns beyond the shared ones |
| --- | --- |
| `team_membership_period` | `member_id`, `team_id`, start boundary, end boundary, `certain_span`; `UNIQUE (id, member_id, team_id)` |
| `team_role_period` | `membership_period_id`, `member_id`, `team_id`, `role team_role`, boundaries, `certain_span` |
| `project_membership_period` | `member_id`, `project_id`, boundaries, `certain_span`; `UNIQUE (id, member_id, project_id)` |
| `project_role_period` | `membership_period_id`, `member_id`, `project_id`, `role project_role`, boundaries, `certain_span` |
| `position` | `title` (non-empty, unique among unarchived), `team_id` (nullable; NULL means org-level), `seat_limit` (NULL = unlimited, else > 0), `created_by`, `created_at`, `updated_at`, `archived_at` |
| `position_appointment` | `position_id`, `member_id`, `title_at_appointment` (non-empty snapshot), boundaries, `certain_span` |
| `member_lifecycle_transition` | `member_id`, `stage lifecycle_stage`, effective boundary (`day` or `semester` only) |
| `member_profile` | `member_id` PK, `cohort_year`, `cohort_season`, `graduation_year`, `graduation_season` (each pair both-or-neither), `updated_by`, `updated_at` |

Renaming a position changes `position.title` only. Appointments keep their
`title_at_appointment`, so position identity and historical title stay independently traceable.
Archiving a position blocks new appointments and keeps all existing ones.

### 3.1 Migration 0013 and backfill

1. `CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public`.
2. Enums, functions, tables, generated columns, CHECKs, partial unique indexes and exclusion
   constraints.
3. For each current `team_membership` row: one ongoing `team_membership_period` with start
   `day` = local date of `joined_at`, source `migration`. `joined_at` is evidence of membership
   commencement only. Then one ongoing `team_role_period` with the current role, start
   `unknown` and source `migration`. Its `recorded_at` (migration time) records when the role
   was observed.
4. The same for each `project_membership` row.
5. No lifecycle transitions, appointments, profiles or earlier roles are created or inferred.

Drizzle models the tables and columns, using a custom `tstzrange` type and `generatedAlwaysAs`.
The extension, functions and exclusion constraints are handwritten SQL in `0013`, as Slice 01 did
with its trigger. `pnpm worktree generate` must report no drift afterwards.

**Extension requirements.** `btree_gist` is a trusted extension in PostgreSQL 13 and later, so the
owning role of the database can create it without superuser rights. This was verified locally on
PostgreSQL 16 (`btree_gist` 1.7, trusted; the database owners are non-superusers). Managed
PostgreSQL compatibility is a **deployment prerequisite**. No deployment provider is established
yet, so it is not claimed as verified.

## 4. Services

Module `lib/progression/`:

- `temporal.ts`: boundary parsing and validation, `lower`/`upper`/core/outer, relation
  classification, display formatting.
- `terms.ts`: the semester windows.
- `capture.ts`: live capture, called by membership writers inside their transactions.
- `history.ts`: manual record, correct and delete-in-error commands for periods and appointments.
- `positions.ts`: catalog commands and seat logic.
- `lifecycle.ts`: lifecycle transitions and profile metadata.
- `archival.ts`: `archiveMember` and `lockAdministratorSet`.
- `read.ts`: directory, profile, position history and access review read models.
- `audit.ts`: visibility classification of progression audit rows.

Authorization lives in `lib/authz/progression.ts`.

### 4.1 Live capture

`captureTeamMembershipChange(tx, actorId, memberId, teamId, previousRole | null, nextRole | null)`
and `captureProjectMembershipChange(...)`. Each must be called after the writer's locks and
membership write, in the same transaction.

The capture locks the affected ongoing period rows `FOR UPDATE`, then reads **one** effective
timestamp:
`greatest(clock_timestamp(), latest open start + 1 microsecond)`. That single value both closes
the predecessor and opens the successor, so same-day and same-second changes keep distinct,
non-zero-length intervals.

| Change | Effect |
| --- | --- |
| null → role (add) | Open a membership period and a role period at `t` (instant, live) |
| role A → role B | Close the role period at `t`; open a role-B period at `t` |
| role → same role (no-op upsert) | Nothing |
| role → null (delete) | Close the role period and the membership period at `t` |
| Removed then re-added | A new membership period. Earlier periods are untouched |

If no ongoing period exists when one is expected (rows written outside the supported writers),
capture opens the missing period with start `unknown` and source `live`. It never fabricates a
start.

**Membership writer inventory.** Every supported writer must call capture:

| # | Writer | Change |
| --- | --- | --- |
| 1 | `saveProject` (create) | Lead project membership insert |
| 2 | `setProjectMember` (role `none`) | Project membership delete |
| 3 | `setProjectMember` (role) | Project membership upsert |
| 4 | `setTeamAccess` (null) | Vertical membership delete (Stage 2 path) |
| 5 | `setTeamAccess` (role) | Vertical membership upsert (Stage 2 path) |
| 6 | `scripts/stage2-seed.ts` | Synthetic vertical membership insert |

Vertical membership changes also gain an audit row (`history.team.membership_changed`,
organizational class). Project changes keep their existing `member_role_changed` audit.

### 4.2 Manual history (administrators only)

- **Record:**
  - A vertical or project membership period, with an optional role that creates a role period
    on the same boundaries.
  - A role period inside an existing period.
  - An appointment. It may be `ongoing`; its title snapshot defaults to the current position
    title and is editable.
- **Correct:** change boundaries, and for appointments the title snapshot. Rules:
  - `instant` boundaries are exact captures and cannot be corrected.
  - For periods backed by a current live membership (ongoing, live or migration source): the
    end cannot be changed or closed, the role cannot change, and only a non-instant start may be
    corrected.
  - Member, scope and source are immutable.
  - Corrections re-run the overlap, containment and seat rules.
- **Delete in error:** only rows with `source = manual`. Deleting a membership period deletes its
  manual role periods in the same transaction. A non-manual child blocks the deletion. The audit
  row keeps the IDs and full boundary codes, so the deletion stays traceable.
- Manual commands never write `team_membership` or `project_membership`.

### 4.3 Positions and seats

Positions can be created, renamed, have their seat limit changed, and be archived
(administrators). Seat rules apply under the position lock:

- **Current occupancy** = the count of ongoing appointments, whether or not their start is known.
  It must stay at or below `seat_limit`. That includes reducing a limit, which is rejected below
  current occupancy.
- **Historical:** an appointment whose core definitely overlaps the cores of `seat_limit` or more
  other appointments is rejected. Uncertain overlaps are allowed and labelled.

### 4.4 Lifecycle and profile

- Transitions are points ordered by their effective windows. A is definitely before B when
  `upper(A) <= lower(B)`.
- Recording or correcting validates against the **chronologically adjacent** transitions:
  - The stage must differ from both neighbours.
  - `new` may only be the first transition.
  - If the new point cannot be definitely ordered against any existing transition (overlapping
    windows), it is rejected with a request for a more precise date.
  - Any non-repeating order is allowed, including inactive → active.
- Delete in error is permitted with audit, and the remaining sequence must still pass the
  neighbour rules.
- The profile stores cohort and expected graduation at semester precision. Nothing is inferred
  from them.

### 4.5 Archival and access review

- `lockAdministratorSet(tx)` = `pg_advisory_xact_lock(<fixed 64-bit key>)`. It must be the
  **first lock taken** in its transaction. Archival uses it now. Any future promotion or demotion
  of `org_permission` must use the same helper; that requirement is documented in its code
  comment.
- `archiveMember(actorId, memberId)` runs these steps in one transaction:
  1. Advisory lock.
  2. Re-resolve that the actor is an administrator.
  3. Lock the target member row `FOR UPDATE`.
  4. Refuse if the target is the last active administrator.
  5. Set `archived_at`.
  6. Delete all of the target's sessions in the transaction (new `revokeAllForMemberTx`).
  7. Audit `account.archived` (administrative class).
- Archival leaves memberships, history, lifecycle, profile and wallet identities untouched.
  Future sign-in through the wallet is already rejected by `lib/auth/verify.ts`
  (`{ status: "archived" }`), which is unchanged. Existing sessions also stop resolving because
  `resolveSession` checks `archived_at`.
- `getAccessReview` (administrators only) lists unarchived members whose latest definitely-ordered
  lifecycle stage is `inactive` or `alumni`, with an archive action. It shows an access-review
  warning and nothing changes automatically.

### 4.6 Audit and visibility classes

All commands call `recordWorkspaceActivity` in the mutation transaction. Its subject type gains
`member` and `position`. Visibility is determined from stored `(subject_type, verb)` by
`progressionAuditClass` in `lib/progression/audit.ts`. Unknown progression verbs classify as
`administrative`, so the classification fails closed.

| Class | Verbs | Future-projection audience |
| --- | --- | --- |
| organizational | `history.team.*`, `history.appointment.*` (subject `member`); `position.*` (subject `position`) | Active members |
| project | `history.project.*` (subject `project`) | Readers of that project |
| personal | `personal.lifecycle.*`, `personal.profile.*` (subject `member`) | The member, leadership, administrators |
| administrative | `account.*` (subject `member`) | Administrators |

Payloads contain IDs and constrained codes only. Boundary codes are encoded as `instant:<iso>`,
`day:<date>`, `semester:<year>-<season>`, `unknown`, `ongoing`. Profile edits record field names
without values. Names and titles are not copied. No activity projection is built in this slice.
Any future projection must apply the class audience **and** current project readability.

## 5. Transactions and lock hierarchy

This extends the Cycle 01 order (projects by ID, member, task, meeting):

> **administrator advisory lock** (first, when taken) → **projects by ID** → **position** →
> **member rows by ID** → **period, appointment and transition rows**

| Command | Locks |
| --- | --- |
| `setTeamAccess` and team capture | target member `FOR UPDATE` (existing) → team period rows |
| `setProjectMember` and project capture | project `FOR UPDATE` (existing) → actor and target member `FOR SHARE` (existing) → project period rows |
| Manual team history | target member `FOR UPDATE` → period rows |
| Manual project history | project `FOR UPDATE` → target member `FOR UPDATE` → period rows |
| Appointment commands | position `FOR UPDATE` → member `FOR UPDATE` → appointment rows |
| Lifecycle and profile | member `FOR UPDATE` → transition rows |
| `archiveMember` | advisory lock → member `FOR UPDATE` |

No existing code locks positions or the advisory key, so no conflicting order is introduced.
Effective timestamps are read after the locks. Commands re-resolve the live principal inside
the transaction. Unauthorized IDs are screened before row locks, following the Cycle 01 F1
pattern.

## 6. Authorization and read models

Policy functions in `lib/authz/progression.ts` are the single source, and future search, export,
analytics and MCP surfaces must call them.

| Data | Read | Write |
| --- | --- | --- |
| Directory (current and all people), current and historical appointments, position catalog and holder history, vertical membership and role history | Every active member | Administrators |
| Project membership and role history | Only projects the viewer can currently read (`scopeReadableProjects`), filtered in SQL with no counts or IDs of hidden projects | Administrators, plus live capture through existing project authority |
| Lifecycle history, cohort, expected graduation | The member themself, leadership, administrators | Administrators |
| Account archival state, access review | Administrators | Administrators |

- Archived or unknown viewers are denied. A historical row never grants access.
- `getMemberProfile` uses one **repeatable-read, read-only** transaction. The viewer's principal
  and grants are resolved inside it, in the same snapshot as the returned rows. Restricted
  sections are **absent from the returned object**, not nulls. Profiles show no tasks, decisions
  or meeting provenance.
- `listMembers({ view: "current" | "all", q, team, lifecycle })`:
  - Field-level authorization is applied before filtering, sorting, counting and serialization.
  - `lifecycle` is accepted only from privileged viewers. Anyone else gets a rejection error
    (`ProgressionFilterError`) and the parameter is never silently honoured.
  - The current view lists unarchived members. All people lists every member, archived
    included, with **identical fields** and no archival, stage or reason field.
- Archived members stay discoverable through All people, their profiles and position histories.
  They never appear in the current directory.
- Unknown member or position IDs return 404. Forbidden writes from authorized readers return 403
  through the existing adapter patterns.

## 7. Interface

The interface reuses `FormDialog`, `WorkspaceForm`, `ConfirmSubmit`, `Badge`, `WorkspaceRecord` and
`RecordSection`, IBM Plex and the semantic tokens.

- **Navigation:** a "Members" item in the shared shell (a declared shared-UI change).
- **`/members`:** Current and All people tabs, search, a vertical filter, and a lifecycle filter
  for privileged viewers only. Columns are name, current appointments and current verticals.
- **`/members/[memberId]`:**
  - The header shows current appointments.
  - Sections: Appointments; Vertical history (periods with nested roles); Project history
    (filtered); Personal progression (lifecycle timeline, cohort, graduation) only for the
    member, leadership and administrators.
  - Boundaries render as "Fall 2024 – Spring 2025", "since Mar 10, 2026", "start unknown" or
    "ended, date unknown". Badges show source (migration, manual) and uncertainty.
  - Administrators get record, correct and delete-in-error dialogs, and an **Archive account**
    action through `ConfirmSubmit` with the consequences spelled out.
- **`/members/positions/[positionId]`:** position holder history for active members.
- **Administration:** new **Positions** (catalog, create, rename, seat limit, archive) and
  **Access review** views beside the existing tabs.
- **`BoundaryField`:** a shared input that chooses exact date, semester or unknown, then the
  matching fields. The end field also offers ongoing and ended with unknown date.
- **Checks:** light and dark themes, 320–1440 px without overflow, keyboard focus and Escape
  restore.

## 8. Shared-surface changes declared up front

- **Schema:** new `db/schema/progression.ts`, exported from `db/schema/index.ts`.
- **Authorization:** new `lib/authz/progression.ts`. `canManageMembers` is reused.
- **Services:** `lib/authz/team-admin.ts` and `lib/workspace/service.ts` (`saveProject`,
  `setProjectMember`) call capture. `lib/workspace/audit.ts` adds subject types.
  `lib/auth/session.ts` adds a transaction-aware revoke.
- **Navigation and shared UI:** `app/components/app-shell.tsx` (Members), the administration nav,
  and the new `BoundaryField`.
- **Global CSS:** scoped additions in `app/workspace-design.css`.
- **Migrations:** `0013_member_progression.sql`, `meta/0013_snapshot.json`, a journal append.
- **Seed:** `scripts/stage2-seed.ts` calls capture.

## 9. Verification plan

- **Temporal unit and parity tests:** TS ↔ SQL parity over every precision combination,
  midnight and DST edges, empty and NULL cores, and the definite, uncertain and undetermined
  relations.
- **Capture:**
  - All six writers.
  - Rollback when capture or audit fails.
  - No-op upsert, remove and re-add, two role changes on the same day and in the same second.
  - Self-healing when a period is missing.
  - The invariant (live rows ↔ ongoing periods) after each writer.
- **Manual history:**
  - Overlap rejection (definite) versus acceptance (uncertain).
  - Containment, live-backed correction limits, instant immutability.
  - Delete-in-error rules, and audit traceability for each command.
- **Lifecycle:** neighbour validation, ambiguous-ordering rejection, reactivation, `new` only
  first, delete re-validation.
- **Positions:** rename preserves snapshots, unlimited seats, seat limit including reduction,
  archived positions.
- **Concurrency:**
  - Two appointments racing for the last seat.
  - Overlapping manual entries.
  - Live change against manual correction.
  - Concurrent archival of the last two administrators.
  - Archival against a simulated demotion using the shared advisory helper.
  - Project membership changes against manual project history.
- **Archival:** sessions removed in the transaction (rolled back on failure), wallet sign-in
  rejected afterwards, identity, wallets and history preserved.
- **Authorization:**
  - The persona matrix: administrator, leadership, Operations lead, vertical member, the member
    themself, a project viewer, archived and unknown actors.
  - Serialized-field absence, hidden-project filtering with no counts, lifecycle filter
    rejection, and same-snapshot reads.
- **Migration:**
  - Fresh replay.
  - Populated `0012` → `0013` upgrade preserving existing rows exactly, with correct backfill.
  - The `btree_gist` presence and catalog check for exclusion constraints.
  - Migration hashes and journal ordering, no drift.
- **Regression:**
  - Stage 2 report and CRUD flow unchanged.
  - The full routine suite and the extended Cycle 01 acceptance suite.
  - Typecheck, lint, production build, `git diff --check`.
- **Browser:** each persona, both themes, 320 / 390 / 768 / 1024 / 1440 px, and keyboard
  interactions.
