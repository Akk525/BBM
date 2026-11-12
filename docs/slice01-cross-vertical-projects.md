# Slice 01: cross-vertical project foundation

Scope: project participation, responsible verticals, flexible project assignment,
transactional authorization/auditing and necessary UI. No meetings, historical roles,
hackathons, alumni, insights, MCP, or external infrastructure implementation.

## Implemented relationships

- `team` remains the permanent vertical; existing IDs, slugs and `/teams` URLs remain.
- `project.team_id` is the single authoritative lead pointer. New projects require
  a lead; existing nullable ownership remains supported without invented backfills.
- `project_team(project_id, team_id)` records participating verticals, with a composite
  primary key, FK constraints, reverse index, creation timestamp and nullable actor.
- `project_membership` remains the only individual project grant. Participation never
  enrolls a vertical's members.
- The existing `project_task` is still the canonical task table. Every task retains a
  responsible vertical and optional project association; no board copies were added.

## Migration 0009 and rollout compatibility

`db/migrations/0009_workspace_modules.sql` is the only new SQL migration. Migrations
0000–0008 were compared byte-for-byte with the start-of-slice snapshot and are unchanged.

1. Create the typed participation junction and its FKs/index.
2. Backfill existing non-null project lead associations. Preserve original project
   and task rows, IDs and historical timestamps. Backfilled association rows receive
   their own creation timestamp; unknown historical actors remain NULL.
3. Install an AFTER INSERT / lead UPDATE compatibility trigger. Older project writers
   automatically create lead participation without knowing about the junction.
4. Enforce the lead's participation with a deferred reverse FK. Compatible project
   creation remains possible despite the circular project/junction relationship.
5. Add the task `(project_id, team_id)` FK to participation, then remove the narrower
   same-lead task FK. The independent task-to-vertical FK remains mandatory.

The migration was applied only to the marked loopback synthetic demo/test databases.
No application `.env`, production database or previously applied SQL was modified.
The Drizzle schema/snapshot records the reverse FK; its deferral and compatibility
trigger are intentionally expressed in the SQL migration because this Drizzle version
has no schema-builder representation for that trigger/deferral behavior.

## Commands and authorization

| Operation | Before | After |
| --- | --- | --- |
| Project management | Administrator or explicit project lead | Unchanged |
| Project task editing | Existing administrator/leadership/project lead/contributor policy | Unchanged; assignment grants no management authority |
| Add project member | New member normally restricted to the project's single vertical | Explicit project manager can add an active member from any vertical |
| Project task assignee | Board intersected vertical membership with project membership; legacy project forms allowed any project role | Active explicit project Lead or Contributor; responsible-vertical membership not required; Viewer/global role alone is insufficient |
| Team-only task assignee | Active member of its vertical | Unchanged |
| Collaborating vertical | Not represented | Explicit manager-controlled participation; no automatic access |
| Lead change | Rejected by project service | Authorized atomic change; new lead is enrolled, previous lead stays a collaborator until explicitly removed |
| Responsible vertical | Required to equal project lead | May be changed to another participating vertical through task editing |
| Participation removal | Not supported | Lead cannot be removed; any dependent task, including archived tasks, blocks removal |

Project mutations share a project-first lock order. Task commands lock involved
projects in stable ID order, then affected members and the task, and recheck stored
scope and live grants. Assignment/revocation and participation/task changes therefore
serialize through the same project lock. Member locks prevent archival from racing
past an assignment check. SQL FKs protect direct referential integrity as well.

Removing a project member or changing them to Viewer clears their task assignments
transactionally. Revocation of an archived member is permitted, but archived members
cannot be granted roles or assigned new work. Active-last-lead checks exclude archived
holders. Removing vertical membership clears only team-only assignments; independent
project assignments remain valid while the member retains contributor authority.

Board and project task editors include optimistic timestamp checks. Task timestamps
advance monotonically at JavaScript millisecond precision, including status updates
and assignment clearing. Stale property edits are rejected rather than overwriting
more recent status or assignment changes. Legacy clients may omit this optional
concurrency token, preserving existing writer compatibility.

## Queries and UI

- Project lists expose participating verticals and filter by any participation.
- Vertical-related projects use the junction and independent project read scope.
- Board project choices and project-member choices use participating projects while
  retaining existing project permissions.
- Project detail displays lead/collaborating verticals, management controls, explicit
  members, and each task's responsible vertical. Edit project changes the lead.
- Task forms select a responsible participating vertical and active contributor.
- Kanban supports cross-vertical assignees without duplicating or reparenting tasks
  silently. Project detail and vertical board use the same task UUID.
- Product labels say Verticals. Technical identifiers/routes remain stable. Shared
  form/navigation/Administration/Settings copy was updated; shell layout was not redesigned.
- CRM policies and Stage 2 membership composite keys, upserts, physical deletion,
  report SQL/aggregates and database role options remain intact.

## Transactional audit

The existing `activity` table records canonical project/task subjects, actor and time.
A shared helper records participation additions/removals, lead changes, project-role
changes, task ownership/project/assignee changes, cleared assignments and status moves.
Previous/new values contain IDs and constrained role/status codes. Private names,
descriptions, wallet data and meeting content are not copied into payloads.

Audit writes run in the mutation transaction. A regression test makes auditing fail
and verifies the participation mutation rolls back with no partial history. This
slice adds no global activity feed or unrestricted audit-query API; existing CRM
feeds remain scoped to their CRM organization/subjects.

## Verification

- `pnpm stage2:test`: 128 tests passed in 27 files on the guarded disposable database.
- `pnpm typecheck`, `pnpm lint`, `git diff --check`: passed.
- `pnpm stage2:build`: passed. Existing nonfatal ox/viem dynamic dependency warning.
- New automated coverage: multiple verticals, one lead, explicit cross-vertical
  membership, contributor-only assignment, unchanged team-only rules, no implicit
  project visibility/counts, invalid participation FKs, lead changes, removal guards,
  canonical task identity, revoked/archived members, assignment clearing, audit
  rollback, stale property edits and queued actor/assignee revocation.
- Automated migration tests replay all migrations into a unique fresh schema inside
  the marked test database, and upgrade representative populated 0008 fixtures.
  Full JSON record comparison verifies unchanged project/task values and timestamps.
  Old project INSERT/lead UPDATE writers and the lead-removal FK are also exercised.
- Actual fresh DATABASE replay: `scripts/slice01-replay.ts` created a uniquely named
  temporary database on the verified local cluster and used Drizzle's migrator.
  Result: 10 applied migrations, 21 public tables. Only its newly created temporary
  database was removed afterward. The script requires an explicit loopback admin URL
  and the existing disposable-cluster marker; it never loads application `.env`.
- Browser: created a synthetic project led by Development, added Research, explicitly
  granted Demo Blake (Operations) Contributor, then assigned a Development task to
  Blake without changing vertical membership. Changed lead to Research, observed the
  dependent-task removal error, reassigned the SAME task to Research, removed and
  re-added Development. The task's board drag persisted after reload, and the same
  status was visible on project detail. Board property saving also passed.
- Browser: project filtering and related-project links recognize collaborating
  verticals. Keyboard Enter/Escape restored task-editor focus. Project detail had no
  document overflow at 320, 390, 768, 1024 or 1440px; light/dark captures reviewed.
- Stage 2 report after browser verification: 2 assignments / 2 members / 1 lead.
  Casey remains unassigned; no demo vertical membership was changed in this slice.

Initial verification caught a UNION ordering error in the migration comparison test,
an audit-rollback fixture attempting to remove the current lead, and an assertion
using the old Teams copy. These were corrected before the passing runs. An audit
helper formatting issue was corrected before the final passing lint check.

## Browser screenshots

- [Project, light](design-review/slice01-project-light.png)
- [Project, dark](design-review/slice01-project-dark.png)
- [Project, mobile dark](design-review/slice01-project-dark-mobile.png)
- [Cross-vertical task on Research Kanban](design-review/slice01-board-dark.png)

Screenshots show actual persisted synthetic records, waiting for fonts/animations.
Only Next.js development tooling was hidden. Captures show verification states as
work moved from To do to In progress; the final sample task was subsequently saved
as Blocked. The synthetic project/task remain in the marked demo for review.

## Files changed in this slice

Database:
- `db/schema/organization.ts`, `db/schema/workspace.ts`, `db/schema/crm.ts`
- `db/migrations/0009_workspace_modules.sql`, `db/migrations/meta/0009_snapshot.json`,
  `db/migrations/meta/_journal.json`

Services and adapters:
- `lib/authz/policy.ts`, `lib/authz/team-admin.ts`
- `lib/workspace/service.ts`, `lib/workspace/validation.ts`, `lib/workspace/audit.ts`
- `lib/tasks/service.ts`, `lib/teams/service.ts`
- `app/workspace-actions.ts`, `app/api/tasks/route.ts`

Project/task UI and shared components:
- `app/projects/page.tsx`, `app/projects/[projectId]/page.tsx`
- `app/teams/[teamId]/team-board.tsx`
- `app/components/workspace-forms.tsx`, `app/components/workspace-directory.tsx`
- `app/workspace-design.css`

Vertical terminology (presentation changes, stable routes):
- `app/components/app-shell.tsx`, `app/components/ui.tsx`
- `app/teams/page.tsx`, `app/teams/[teamId]/page.tsx`, `app/teams/error.tsx`
- `app/admin/teams/administration-nav.tsx`, `app/admin/teams/membership-control.tsx`,
  `app/admin/teams/page.tsx`, `app/admin/teams/report/page.tsx`,
  `app/admin/teams/report/error.tsx`, `app/admin/teams/team-access-table.tsx`
- `app/settings/page.tsx`

Tests, tooling and documentation:
- `tests/project-participation.test.ts`, `tests/project-migrations.test.ts`,
  `tests/workspace-ui.test.ts`
- `scripts/slice01-replay.ts`
- `docs/stage2-recording-script.md`, this report and the four screenshots above

Existing uncommitted Administration/Teams work and unrelated submission artifacts
were retained. `db/client.ts`, existing seeds and previously applied SQL were unchanged.

## Risks, limits and next slice

- Archived dependent tasks continue blocking removal of participation. This slice
  provides active task reassignment, not a history-rewriting archived-task editor.
- Legacy nullable leads and any legacy ineligible assignees survive migration as-is;
  new assignments/saves are validated and require explicit correction where needed.
- Vertical board visibility remains vertical-scoped. A contributor outside that
  vertical can use project-authorized task views; assignment does not grant roster access.
- Existing leadership project-task authority is intentionally preserved.
- Existing meeting-origin validation is unchanged; no board meeting/audience work
  was added. Meetings and My Work retain their existing project-task views.
- Project locking favors correctness over high write concurrency at this club's scale.
- Audit history remains the existing activity infrastructure, not a new feed/UI or
  database-enforced immutable event store.
- The compatibility trigger and deferred FK must be retained in future migrations.
- No production migration/release occurred. Any later release needs separate approval.

Recommended next slice after review: typed project-to-organization/opportunity CRM
associations, with independent authorization at both ends and the same transactional
audit boundary. No next-slice implementation was started. No commit, push or deploy.
