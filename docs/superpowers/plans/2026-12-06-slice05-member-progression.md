# Slice 05 · Member progression: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline, chosen by the
> user's authorization to implement in this session). Steps use checkboxes.

**Goal:** Implement the approved spec
`docs/superpowers/specs/2026-12-06-slice05-member-progression-design.md`.

**Architecture:** New typed history tables, with a generated `certain_span` and exclusion
constraints, beside the authoritative live membership tables. A `lib/progression/` domain module
handles capture, manual history, positions, lifecycle, archival and read models. A
`lib/authz/progression.ts` policy is the single authorization source. Thin server actions and new
`/members` and administration pages sit on top.

**Tech stack:** Next.js 15, React 19, PostgreSQL 16 with `btree_gist`, Drizzle 0.38 and drizzle-kit
0.30, Zod 3, Vitest 3, Biome.

## Global constraints

- Run everything from `/Users/aditya/Projects/BUM-claude-slice-04` with `pnpm worktree …`.
  Set `WORKTREE_PG_BIN=/opt/homebrew/opt/postgresql@16/bin`. Run one Vitest suite at a time.
- Live `team_membership` and `project_membership` stay authoritative for access. Physical deletes
  are preserved.
- History never grants access. Never fabricate dates. Unknown is never infinite.
- Accepted migrations 0000–0012, their snapshots and the journal prefix stay byte-identical.
- The audit (`recordWorkspaceActivity`) runs in the mutation transaction and holds IDs and codes
  only.
- Lock order: advisory → projects → position → members → history rows. Read effective timestamps
  after locks.
- Public copy says BoilerBlockchain Workspace. Reuse the shared UI components and tokens.
- Commits: the spec is already committed (`791c008`). **One scoped implementation commit, after
  full verification**, as the user instructed. Do not merge, push or deploy.
- Do not weaken existing tests or historical migration assertions.

## File map

| File | Responsibility |
| --- | --- |
| `db/schema/progression.ts` | Enums, `tstzrange` custom type, the 8 tables, generated `certain_span` |
| `db/schema/index.ts` | Export progression |
| `db/migrations/0013_member_progression.sql` (+ snapshot, journal) | Generated DDL plus handwritten extension, functions, exclusions, backfill |
| `lib/progression/terms.ts` | Season windows, local-midnight conversion |
| `lib/progression/temporal.ts` | Boundary schema and types, lower/upper/core/outer, relation, codes, formatting |
| `lib/progression/capture.ts` | Live capture for team and project memberships |
| `lib/progression/history.ts` | Manual period, role and appointment commands |
| `lib/progression/positions.ts` | Position catalog commands, seat checks |
| `lib/progression/lifecycle.ts` | Lifecycle transitions and profile metadata |
| `lib/progression/archival.ts` | `lockAdministratorSet`, `archiveMember` |
| `lib/progression/read.ts` | `listMembers`, `getMemberProfile`, `listPositions`, `getPositionHistory`, `getAccessReview` |
| `lib/progression/audit.ts` | `progressionAuditClass`, boundary audit codes |
| `lib/progression/errors.ts` | `ProgressionRuleError`, `ProgressionFilterError` |
| `lib/authz/progression.ts` | Policy functions |
| `lib/auth/session.ts` | `revokeAllForMemberTx` |
| `lib/workspace/audit.ts` | Subject types `member` and `position` |
| `lib/authz/team-admin.ts`, `lib/workspace/service.ts`, `scripts/stage2-seed.ts` | Call capture |
| `app/progression-actions.ts` | Server actions (session, origin, Zod, revalidate) |
| `app/components/boundary-field.tsx`, `app/components/progression-forms.tsx` | Shared boundary input and history dialogs |
| `app/members/page.tsx`, `app/members/[memberId]/page.tsx`, `app/members/positions/[positionId]/page.tsx` (+ `loading`/`error`) | Directory, profile, position history |
| `app/admin/positions/page.tsx`, `app/admin/access-review/page.tsx`, `app/admin/teams/administration-nav.tsx` | Administration views |
| `app/components/app-shell.tsx`, `app/workspace-design.css` | Navigation item, scoped CSS |
| `tests/progression-*.test.ts`, `tests/progression-migrations.test.ts` | Verification |
| `docs/slice05-member-progression.md`, `docs/design-review/slice05-*.png` | Report and screenshots |

## Task 1: Schema, migration 0013, temporal core with TS ↔ SQL parity

**Produces:**

- `type Boundary = {precision:"instant",at:Date} | {precision:"day",date:string} | {precision:"semester",year:number,season:"spring"|"summer"|"fall"} | {precision:"unknown"}`
- `type End = {state:"ongoing"} | ({state:"ended"} & Boundary)`
- `lowerOf(b)` and `upperOf(b)`: `Date | null`
- `certainCore(start, end)`: `{lower:Date, upper:Date|null} | "empty" | null`
- `outerRange(start, end)`
- `relation(a, b)`: `"definite" | "uncertain" | "undetermined" | "disjoint"`
- `boundaryCode(b | End)`: `string`
- `formatInterval(start, end)`: `string`
- `boundaryColumns(prefix, b)` and `fromColumns(prefix, row)`
- Zod `boundaryInput` and `endInput` (form fields `<prefix>Precision`, `Date`, `Year`, `Season`, and `endState`)

Steps:

- [ ] Write `db/schema/progression.ts` with enums `boundary_precision`, `academic_season`,
      `period_end_state`, `history_source`, `lifecycle_stage`. A shared `boundary(prefix)` column
      helper, `startColumns`/`endColumns`, and the `tstzrange` customType. `certain_span` uses
      `generatedAlwaysAs(sql\`progression_certain_core(...)\`)`. Add FKs, composite unique and FK
      pairs, partial unique indexes and CHECKs per spec §2.6 and §3.
- [ ] Run `pnpm worktree generate --name member_progression`, then edit `0013` so it opens with
      `CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;`, the three IMMUTABLE
      functions and the contradiction-check function, all before the tables. It closes with the
      exclusion constraints and the backfill `INSERT … SELECT` statements from §3.1.
- [ ] Write failing `tests/progression-temporal.test.ts`. For each case in a matrix, compare TS
      `certainCore` against `SELECT progression_certain_core(...)`. The matrix covers: every
      start precision × every end state and precision; same-day instants; local midnight
      (05:00Z/04:00Z); the spring-forward 2026-03-08 and fall-back 2026-11-01 days; semester
      windows at year end; empty-core and NULL-core cases. Add relation-classification tests and
      a CHECK rejection for end ≤ start and end-definitely-before-start.
- [ ] Implement `terms.ts` and `temporal.ts`. Local midnight uses `Intl` with
      America/Indiana/Indianapolis offsets computed per date (no fixed offset).
- [ ] Run `pnpm worktree migrate`, then the temporal test (expect PASS).
- [ ] Write `tests/progression-migrations.test.ts` following the pattern of
      `tests/board-meetings-migrations.test.ts`:
  - Fresh replay into a unique schema has the 8 tables, `btree_gist`, and 5 exclusion
    constraints (`pg_constraint.contype = 'x'`).
  - A populated 0012 fixture (team and project memberships, tasks, meetings) upgraded to 0013
    keeps every pre-existing table row identical as JSON.
  - The backfill creates one ongoing period per membership with day start = local `joined_at`
    date, plus role periods with unknown start, all with source `migration`.
- [ ] Run `pnpm worktree replay` and `pnpm worktree generate --name drift_check` (expect no
      changes).

## Task 2: Live capture through all six writers

**Consumes:** Task 1 tables and helpers.

**Produces:**

- `captureTeamMembershipChange(tx, actorId|null, memberId, teamId, prev: TeamRole|null, next: TeamRole|null): Promise<void>`
- `captureProjectMembershipChange(tx, actorId|null, memberId, projectId, prev: ProjectRole|null, next: ProjectRole|null): Promise<void>`

Steps:

- [ ] Write failing `tests/progression-capture.test.ts`:
  - Writer 1 (`saveProject` creating a lead period).
  - Writers 2–3 (`setProjectMember` for add, role change, no-op, remove, re-add).
  - Writers 4–5 (`setTeamAccess` for add, role change, no-op, delete, re-add, plus the real
    `/api/admin/team-memberships` POST).
  - Writer 6 (the seed function, refactored to export a callable `seedStage2(db)`).
  - Two role changes in the same transaction-free sequence within one second, giving distinct
    instants and no zero-length periods.
  - Self-heal when a live row was inserted by raw SQL (start unknown).
  - An injected capture failure rolls back the membership write.
  - Invariant helper `assertHistoryMatchesLive()`: every live row has exactly one ongoing
    membership period and role period with the same role, and no ongoing period lacks a live
    row. It is called after each case.
- [ ] Implement `capture.ts`:
  - Lock the ongoing period rows `FOR UPDATE`.
  - `t = select greatest(clock_timestamp(), max_open_start + interval '1 microsecond')`.
  - Close and open per the spec §4.1 table.
- [ ] Wire `setTeamAccess`: read the previous role under the member lock, call capture, and audit
      `history.team.membership_changed` (subject `member`, changes `teamId` and `role`) when the
      role changed.
- [ ] Wire `setProjectMember`: the existing `existing?.role` is the previous role. Call capture
      after the write.
- [ ] Wire `saveProject` after the lead insert.
- [ ] Refactor the seed to call capture.
- [ ] Extend `recordWorkspaceActivity` subject types with `"member" | "position"`.
- [ ] Run the capture tests plus the existing `team-admin`, `team-report`, `project-participation`
      and `workspace-modules` suites (expect PASS).

## Task 3: Policy, manual history, positions, lifecycle and profile commands

**Produces:**

- `lib/authz/progression.ts`:
  - `canReadOrganizationalHistory(p)`
  - `canReadPersonalProgression(p, subjectId)`
  - `canManageProgression(p)`
  - `canReadAccountState(p)`
- `history.ts`:
  - `recordMembershipPeriod(actorId, input)` and `recordRolePeriod(actorId, input)`
  - `correctPeriod(actorId, input)`
  - `deletePeriodInError(actorId, input)`
  - `recordAppointment`, `correctAppointment`, `deleteAppointmentInError`
- `positions.ts`: `createPosition`, `updatePosition` (title, seatLimit), `archivePosition`
- `lifecycle.ts`:
  - `recordLifecycleTransition`, `correctLifecycleTransition`, `deleteLifecycleTransitionInError`
  - `setMemberProfile`
- `audit.ts`: `progressionAuditClass(subjectType, verb)`, returning
  `"organizational" | "project" | "personal" | "administrative" | null` (null for non-progression
  rows)
- Errors: `ProgressionRuleError` (user-safe message); `WorkspaceAccessError` is reused for 404s.

Steps:

- [ ] Write failing `tests/progression-history.test.ts`:
  - Only administrators can write. Leadership, member and archived actors are denied.
  - A definite-overlap manual period is rejected (DB constraint and service message).
  - Uncertain semester overlap is accepted.
  - A manual period that is ongoing is rejected.
  - A role outside its parent's known bounds is rejected.
  - A live-backed ongoing period: end correction rejected, unknown start → semester accepted.
  - Instant boundary correction rejected.
  - Delete-in-error is allowed for manual rows and rejected for live and migration rows; the
    deletion is traceable through the audit codes.
  - Manual commands leave the live tables unchanged.
- [ ] Write failing `tests/progression-positions.test.ts`:
  - A rename keeps `title_at_appointment`.
  - An unlimited seat limit allows any number of holders.
  - Seat limit 1 with an ongoing holder of unknown start rejects a second ongoing appointment.
  - Reducing the limit below occupancy is rejected.
  - A historical definite overlap over the limit is rejected, and an uncertain one is accepted
    with a flag.
  - An archived position rejects new appointments and keeps the old ones.
  - The position-history order is correct.
- [ ] Write failing `tests/progression-lifecycle.test.ts`:
  - The neighbour rules (insert in the middle, repeat stage rejected).
  - `new` only first.
  - inactive → active accepted.
  - A same-semester ambiguity is rejected, and a day inside a different semester is accepted.
  - A deletion that would create adjacent duplicates is rejected.
  - Unknown and instant precision are rejected.
  - Profile pairs must be both-or-neither.
  - The audit holds field names only (no graduation values in the payload).
- [ ] Write a failing audit-classification test covering every verb emitted by the services
      (collected from activity rows written during the suites) and unknown verbs.
- [ ] Implement the policy, errors, history, positions, lifecycle and audit modules with the §5
      locks. Every boundary input is validated with `temporal.ts`.
- [ ] Run the four suites (expect PASS).

## Task 4: Archival, access review and the administrator lock

**Produces:**

- `lockAdministratorSet(tx)`
- `archiveMember(actorId, memberId)`
- `revokeAllForMemberTx(tx, memberId)`
- `getAccessReview(actorId)`

Steps:

- [ ] Write failing `tests/progression-archival.test.ts`:
  - The administrator-only check.
  - Archiving deletes sessions and sets `archived_at`.
  - An injected audit failure rolls back both.
  - Afterwards `verifySiwe`/`resolveSession` deny the member's wallet session (use the existing
    verify-route test harness pattern).
  - Wallets, history, lifecycle and profile rows are unchanged.
  - The last active administrator is refused.
  - Two concurrent archivals of the only two administrators: exactly one succeeds (two pooled
    clients with `pg_sleep` gating, as in `tests/acceptance/a3-queued-concurrency.test.ts`).
  - A simulated demotion transaction using `lockAdministratorSet` serializes with archival.
  - The access review lists an unarchived alumnus, never an archived one, and is denied to
    non-administrators.
- [ ] Implement `archival.ts`, `session.ts` and the `read.ts` `getAccessReview`.
- [ ] Run the suite (expect PASS).

## Task 5: Read models and authorization confidentiality

**Produces:**

- `listMembers(actorId, input)`: `{ rows: MemberRow[], teams, canFilterLifecycle }`, where
  `MemberRow = {id, displayName, appointments: {positionId,title}[], verticals: {teamId,name,role}[]}`
- `getMemberProfile(actorId, memberId)`: `{ member:{id,displayName}, appointments, verticalHistory, projectHistory, personal?, account? }`
- `listPositions(actorId)` and `getPositionHistory(actorId, positionId)`

Steps:

- [ ] Write failing `tests/progression-read.test.ts`:
  - Persona matrix: administrator, leadership, Operations lead, plain member, self, project
    viewer, archived actor, unknown actor.
  - `personal` and `account` keys are absent (not undefined-valued) for unauthorized viewers,
    checked via `Object.keys` and `JSON.stringify`.
  - A hidden project's name or ID never appears in the serialized profile, and no count is
    exposed.
  - The lifecycle filter is rejected for a member and works for leadership.
  - Archived members are absent from current and present in all, with identical row keys.
  - The position history includes archived members.
  - Same snapshot: revoke the viewer's project grant in a concurrent transaction after the
    profile transaction started; the result is consistent with the start snapshot. Revoking
    before the call hides the history.
  - Unknown IDs throw `WorkspaceAccessError`.
- [ ] Implement `read.ts` with a repeatable-read, read-only transaction, the principal resolved
      inside it, and SQL filtering.
- [ ] Run the suite (expect PASS).

## Task 6: Concurrency suite

- [ ] Write `tests/progression-concurrency.test.ts` using the queued pattern from
      `tests/acceptance/a3-queued-concurrency.test.ts`:
  - Two appointments racing for the last seat (one succeeds).
  - Overlapping manual periods for the same member and vertical (one succeeds).
  - `setTeamAccess` role change against a manual start correction on the same ongoing period
    (both serialize, invariant holds).
  - `setProjectMember` removal against a manual project period record (serialized, no deadlock).
  - Archival against a project membership change for the same member (no deadlock).
- [ ] Run the suite (expect PASS) and fix the lock order if anything fails.

## Task 7: Interface

- [ ] `boundary-field.tsx`: a precision select (exact date / semester / unknown), with fields
      shown conditionally through CSS `:has()` so it works without JavaScript. The end variant
      adds ongoing and ended with unknown date.
- [ ] `progression-actions.ts`: server actions for every command, following the
      `app/workspace-actions.ts` pattern (session, origin, safe errors, `revalidatePath`).
- [ ] `progression-forms.tsx`: dialogs for period, role, appointment, correction, lifecycle,
      profile, position, plus the archive confirm.
- [ ] The pages listed in the file map, with `loading` and `error` boundaries. The Members nav
      item. Administration nav tabs Positions and Access review.
- [ ] Add a `tests/ui-navigation.test.ts` assertion for the Members item, plus a page-render test
      that the profile page omits personal sections for a member viewer (following the existing
      `tests/workspace-ui.test.ts` render pattern if present).
- [ ] Run typecheck and lint.

## Task 8: Full verification, browser checks, report and commit

- [ ] `pnpm worktree test` (routine), then
      `WORKSPACE_EXTENDED_ACCEPTANCE=1 ACC_ITER=100 pnpm worktree test .acceptance.ts`.
- [ ] `pnpm typecheck`, `pnpm lint`, `git diff --check`, `pnpm worktree build`,
      `pnpm worktree replay`, `pnpm worktree generate --name drift_check` (no changes).
- [ ] Byte-compare migrations 0000–0012 and snapshots against `14cd018`.
- [ ] Run `pnpm worktree setup` (fresh seed), then `pnpm worktree dev` on 3004. In Chrome, check
      these personas: administrator records positions, appointments, backfill and lifecycle, and
      archives an account; leadership sees personal data; a plain member sees no personal data
      and no hidden projects. Check both themes, 320/390/768/1024/1440 px and keyboard use, and
      save screenshots to `docs/design-review/slice05-*.png`.
- [ ] Confirm the Stage 2 report is unchanged after the browser checks.
- [ ] Write `docs/slice05-member-progression.md` with the 12 required sections, then make the
      scoped commit. Record the SHA in the report with a follow-up amend-free doc commit.
