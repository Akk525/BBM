# Slice 03 · Project execution

## Preflight and implementation plan

The assigned worktree started clean on `feat/slice-03-project-execution` at
`b2c4a09627b8056f9b671a505dbcf8bf52807637`. The Codex launcher selected app port
3003 and PostgreSQL port 55484. The guarded baseline replay verified the test
profile marker and replayed 11 accepted migrations into a fresh disposable database
with 23 public tables.

Reviewed AGENTS.md, the local worktree guide, ADRs, the domain model and MVP, Slice
01 and 02 reports, and the shipped project, task, CRM, authorization and activity
services. The conceptual model derives milestone progress from a separate development
Issue entity. The shipped workspace has one canonical task table. Slice 03 uses
that table and manual milestone status. The project description continues to carry
the project's objective.

| Area | Expected change |
| --- | --- |
| Shared schema | Export `db/schema/project-execution.ts` from `db/schema/index.ts`. Extend `db/schema/workspace.ts` with a composite unique task key for same-project foreign keys. |
| Authorization | Reuse project read, manager, and project-first mutation policies. Add a narrowly scoped publishing policy for administrators and explicit leads/contributors. |
| Services | Add a project execution service and command validation. Share the active project-task visibility predicate with existing task readers. Detach and audit links when an existing task moves to another project or becomes team-only. Reuse transactional activity recording. |
| Interface | Add execution sections and a server action on project detail. Use the existing record, dialog, form, typography and token patterns. Scope styling to execution sections. |
| Migration metadata | Append final 0011 SQL, the snapshot generated from accepted 0010, and the journal entry. |
| Verification | Test entity lifecycles, task permissions, concurrency, rollback, and upgrade/replay. Verify the guarded application in an isolated browser profile. |

Slice 04 may touch the shared schema exports, canonical task schema and writes,
authorization and task reads, project detail, and migration journal. Integrate Slice
03 first. Reconcile Slice 04's task authorization with the shared project-task
predicate and its writes with the existing task move cleanup. The execution
projection uses only canonical task fields and omits provenance. Generate final 0012
from the accepted 0011 snapshot and verify the combined app during integration.

## Implementation summary

Project detail now presents milestones, reported progress, and outcomes. The existing
task list supplies the canonical task rows, and milestone links move focus to those
rows. The properties panel labels the existing task-derived count **Task completion**.
Progress updates capture an authored summary and optional blockers, next steps, and
reporting dates. Outcomes capture a typed result, date, recording actor, and optional
HTTP(S) evidence link. Managers can record outcomes on active projects. The existing
project relationships and participation sections remain available.

## Ontology and lifecycle

| Record | Relationships and constraints | Lifecycle |
| --- | --- | --- |
| `project_milestone` | UUID, project FK, creator FK, non-empty title, optional description and target date, typed status, nonnegative position, creation/modification/completion/archive timestamps. The database requires completion time exactly when completed and bounds completion and archive times by the record timestamps. | Starts planned. Active milestones are ordered by position and UUID. Creation appends a position under the project lock. Reordering swaps adjacent active positions. Archival is final in this slice and retains the checkpoint and task relationships. |
| `project_milestone_task` | Typed many-to-many junction with a composite primary key, creator FK and time. Composite FKs reference `(project_id, id)` at both ends. Reverse task index supports cleanup. Several checkpoints can share a single canonical task. | Linking and unlinking use the canonical project task policy. Milestone completion leaves task status unchanged. Task or milestone archival retains the association. Task archival hides the row from current task projections. An authorized task move out of its project atomically unlinks its old milestones and records each removal. |
| `project_update` | UUID, project FK, author FK, required summary, optional blockers and next steps, optional date range, reporting/modification timestamps. Reporting periods require both boundaries in chronological order. | Newest reporting timestamp first, with a UUID tie-breaker. Edits preserve authorship, creation time, and reporting time. An edited indicator distinguishes corrected reports. |
| `project_outcome` | UUID, project FK, original recorder FK, category enum, non-empty description, outcome date, optional HTTP(S) URL and record timestamps. Categories cover prototype, deployment, research, education, hackathon submission, partner adoption, discontinued initiatives, and other. | Newest outcome date first, with a UUID tie-breaker. Managers can correct the record. Original recorder and creation time are stable. |

Planned, in-progress, and blocked milestones can move among those states and can
be completed or cancelled. Completed milestones reopen to in progress and clear
their completion time. Cancelled milestones can return to planned. A subsequent
completion records a new time. Reordering, editing and archiving use version
checks. Project and task archival respect the existing active-task query boundary.
Milestone state and reported progress are entered manually.

## Authorization

| Active actor | Read execution data | Manage milestones, task links and outcomes | Publish updates | Edit updates |
| --- | --- | --- | --- | --- |
| Organization administrator | Yes | Yes | Yes | Any |
| Explicit project lead | Yes | Yes | Yes | Any |
| Explicit project contributor | Yes | | Yes | Own |
| Explicit project viewer | Yes | | | |
| Organization leadership without a lead/contributor grant | Yes | | | |
| Member with no project grant, including a participating vertical member | | | | |
| Archived or unknown member | | | | |

Archived projects permit authorized historical reads and deny all execution writes.
The shared project-task predicate filters linked records and manager selectors.
Execution task projections contain UUID, title and status. Project access is
checked before loading any rows or returning counts, choices or links. Reads use
one repeatable-read snapshot. Writes lock the active project first and then check
the live actor and grants in the same transaction. A queued mutation behind a
committed revocation fails. Existing project task and team-only task permission
rules still apply to their normal writers.

## Audit

Every operation writes project-scoped activity with the actor, time, project
subject and relevant record IDs. Status changes, position changes, categories,
and task association changes include bounded before/after values. Text and evidence
URLs stay in their typed records. Manager corrections record the editing actor
while preserving the original author or recorder. Task move cleanup audits against
the original project. Audit failures roll back the write and any link or order
changes in its transaction.

## Migration and integration

`0011_project_execution.sql` adds four tables, two enums, and the matching unique
key on `project_task(project_id, id)`. The generated SQL was reordered to establish
that key before creating the referencing FK. The 0011 snapshot descends from the
accepted 0010 snapshot. Prior SQL and snapshots are byte-identical to the baseline.
The migration performs no backfill and preserves the project lead compatibility
trigger and deferred FK from 0009.

The preflight table lists shared changes actually made. The task scope shared by
project detail, My Work, boards and execution must stay aligned when integrating
Slice 04. Enforce confidential meeting or decision visibility before any provenance
or dependent count is returned, including on execution task traversal if Slice 04
introduces a stricter task-row policy. Keep the task move cleanup in the canonical
writer. Integrate 0011 first, then regenerate 0012 from its snapshot and verify the
combined application. The meeting worktree and database were outside Slice 03.

## Verification

| Command or check | Result |
| --- | --- |
| `pnpm worktree migrate` | Applied 0011 to both marked Codex profiles. |
| `pnpm worktree replay` | 12 applied migrations and 27 public tables on a newly created disposable database. |
| `pnpm worktree generate --name slice03_drift_check` | No schema changes. |
| `pnpm worktree test tests/project-execution.test.ts` | 12 passed. |
| `pnpm worktree test` | 157 tests passed in 30 files, including Stage 2 membership CRUD/report, Slice 01, Slice 02, and Slice 03. |
| Populated migration and metadata tests | Replayed accepted SQL to 0010, preserved populated project, participation, memberships, tasks, meeting provenance, decisions, CRM relationships, and activity records, and checked the retained trigger, deferred FK, ordered journal and snapshot ancestry. |
| `pnpm typecheck`, `pnpm lint`, `git diff --check` | Passed. |
| `pnpm worktree build` | Passed with the existing nonfatal ox/viem dynamic dependency warning. |

Independent execution tests cover status/timestamps, archive and ordering, stale
edits, same-project and team-only association constraints, canonical task identity
and Kanban status, existing provenance, archival visibility, task moves, reporting
chronology and ownership, typed outcomes, role and request-origin enforcement,
access-scoped traversal, concurrent revocation and audit rollback.

### Browser verification and screenshots

The guarded development server ran on port 3003. An isolated local Chrome profile
used the synthetic administrator. The browser created and reordered milestones,
archived one, linked the same task to two checkpoints, completed a checkpoint while
the task remained in progress, published and edited a progress update, and recorded
a dated outcome with an evidence link. Records persisted after reload. The scripted
progress form submission took under one second after the synthetic text was ready
to enter. Keyboard checks covered Enter to open, initial field focus, Escape and
restored trigger focus, and navigation to a focused canonical task row via its
milestone link. The layout had no horizontal document overflow at 320, 390, 768,
1024, or 1440 px after the shared workspace resize transition settled. The progress
dialog also fit at 320 and 390 px. An unauthenticated session redirected to sign-in.
The integration
tests also rendered the authenticated viewer and verified all write controls were
absent.

- [Desktop project in light mode](design-review/slice03-project-light.png)
- [Progress updates and outcomes in dark mode](design-review/slice03-project-dark.png)
- [Project at 390 px in dark mode](design-review/slice03-project-mobile-dark.png)
- [Progress update dialog in dark mode](design-review/slice03-update-dialog-dark.png)

Screenshots use the persisted synthetic **Workshop Check-in Pilot** project. The
captures hide the Next.js development indicator.

## Known limitations

- Execution records are managed from project detail. Archived milestones are
  available through its history disclosure and have a read-only lifecycle.
- An archived task's association remains stored. Its task details stay outside the
  active-task read policy. Project archival also hides linked task details under
  that policy.
- Task selectors and timelines currently load the readable project records in full.
- The repository's shared activity table stores mutation accountability. The
  project page provides the current text and edit indicators.
- Browser capture used the administrator profile. The authenticated viewer state
  was verified through the server-rendered integration test. Combined Slice 03 and
  Slice 04 acceptance is pending integration review.

## Complete file inventory

| Area | Files |
| --- | --- |
| Schema | `db/schema/project-execution.ts`, `db/schema/index.ts`, `db/schema/workspace.ts` |
| Migrations | `db/migrations/0011_project_execution.sql`, `db/migrations/meta/0011_snapshot.json`, `db/migrations/meta/_journal.json` |
| Authorization and services | `lib/authz/policy.ts`, `lib/tasks/project-scope.ts`, `lib/tasks/service.ts`, `lib/workspace/project-execution.ts`, `lib/workspace/project-execution-validation.ts`, `lib/workspace/service.ts` |
| Application | `app/project-execution-actions.ts`, `app/components/project-execution.tsx`, `app/projects/[projectId]/page.tsx`, `app/workspace-design.css` |
| Tests | `tests/project-execution.test.ts`, `tests/project-crm-migrations.test.ts` |
| Review artifacts | `docs/slice03-project-execution.md`, `docs/design-review/slice03-project-light.png`, `docs/design-review/slice03-project-dark.png`, `docs/design-review/slice03-project-mobile-dark.png`, `docs/design-review/slice03-update-dialog-dark.png` |
