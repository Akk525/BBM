# Teams Workspace and native Kanban review

Implemented as two verified slices. Scope ends at Teams and the shared Task domain.
Projects, My Work, meetings, CRM, Administration and the application shell were not
redesigned. Earlier uncommitted Administration changes were retained.

## Inspection and implementation plan

Inspected team/member/membership schemas, all existing Teams pages and forms,
Administration membership writes and reporting, live authorization policies, shared
directory/record components, theme tokens, migrations and workspace tests. Compared
the approved Relationships, Administration and team references in `elegance/`.

Existing functionality included team creation/editing, scoped team reads, explicit
project membership and project-only tasks. The missing pieces were a truthful team
update timestamp, efficient directory summaries, a complete team detail layout,
team-only tasks and a real interactive board.

1. Reuse `WorkspaceDirectory`, `WorkspaceRecord`, `TeamForm`, semantic tokens and
   `MembershipControl`. Add scoped SQL directory counts/leads, Overview/Members/
   Related records sections, a team update timestamp and the shared Task extension.
   Verify persistence and access boundaries before building interactions.
2. Add the Board tab, task forms/panel, native drag/status persistence, assignee/
   priority/UTC due-date filters, deep links and keyboard/touch alternatives. Verify
   the full suite, actual browser interactions, both themes, responsive layout and build.

Slice 1 passed 39 tests in five suites, typecheck and lint. A team was then created
through the UI and assigned a lead using the existing membership endpoint, before
proceeding to Slice 2.

## Files changed in this slice

| Files | Purpose |
| --- | --- |
| `app/teams/page.tsx` | Searchable directory with real focus, leads, active member counts, update timestamps and membership filter |
| `app/teams/[teamId]/page.tsx` | Canonical Overview, Members, Board and Related records tabs with contextual properties |
| `app/teams/[teamId]/membership-editor.tsx` | Active-member selection reusing existing membership CRUD |
| `app/teams/[teamId]/team-board.tsx` | Native Kanban, create/edit panel, persisted moves, filters, pending/error/empty states and keyboard focus handling |
| `app/api/tasks/route.ts` | Origin/session protected canonical task writes, strict owning-team input, validated fields and conflict responses |
| `lib/teams/service.ts` | Permission-scoped directory aggregates and related-record/roster reads |
| `lib/tasks/model.ts`, `lib/tasks/service.ts` | Shared Task types, filters, canonical retrieval and permission-scoped board reads |
| `lib/workspace/service.ts`, `lib/workspace/validation.ts` | Extend existing task writes to team-only tasks and optional project association; preserve existing project authority and update team metadata timestamps |
| `db/schema/organization.ts`, `db/schema/workspace.ts` | Typed timestamp, owning-team field, optional project, Blocked and integrity constraints |
| `db/migrations/0008_workspace_modules.sql`, `db/migrations/meta/0008_snapshot.json`, `db/migrations/meta/_journal.json` | Minimal incremental migration and Drizzle metadata |
| `app/workspace-design.css` | Scoped Team/Board presentation, responsive filters/columns and mobile board-first ordering |
| `tests/teams-tasks.test.ts`, `tests/tasks-api.test.ts`, `tests/task-filters.test.ts` | Persistence, scopes, memberships, project association, API security, movement conflicts and filter boundaries |
| `docs/stage2-recording-script.md` | Refresh schema source bookmarks; demonstration steps remain unchanged |
| This review and `teams-*.png` | Verification record and actual browser screenshots |

No changes to membership mutation/report services were needed in this slice. Files
already changed by the preceding Administration slice remain in the worktree.
Unrelated worktree files were not changed.

## Database and canonical task identity

Migration 0008 was applied only to the separately marked local demo/test databases.

- Adds `team.updated_at`, initialized from the actual creation timestamp. It changes
  on manual team-information edits; it does not claim to be an activity timestamp.
- Extends the existing `project_task` table rather than creating a second task table.
  Existing task IDs, meeting links, timestamps, roles and archival behavior remain.
- Adds mandatory `team_id`, backfilled from each task’s actual project; allows null
  `project_id`; adds Blocked while retaining the legacy In review value.
- Adds owning-team FK, `(team_id, status)` index, nonblank-title check, project
  `(id, team_id)` uniqueness and a composite FK preventing cross-team project links.
- Does not modify team membership composite keys, membership FKs, roles or CRUD.

Existing project tasks appear on the team board only when independently readable.
Tests read the same ID/status through project-task and board services. Existing
project and personal interfaces continue their established project-task reads;
team-only tasks are deliberately not added to those interfaces before review.

## Authorization behavior

| Operation | Server-enforced boundary |
| --- | --- |
| Team directory/detail/roster | Administrators and leadership can read organization teams; ordinary members can read their own teams |
| Create/edit team information | Administrator only; slug remains stable on edit |
| Team membership management | Administrator only, using the existing session/Origin checked endpoint and transactional service |
| Team-only task reads | Team read policy |
| Team-only task creation/edit/status/archive | Administrator or current team lead; organization-wide visibility alone does not grant writes |
| Project-linked task reads/writes | Existing project read/task-write policy; team membership alone never reveals a private project task |
| Project association changes | Must be authorized in both the stored old scope and supplied new scope; owning team cannot change |
| Board assignees | Active team members; project-linked assignees must also have project membership |
| Status movement | Validated status and fresh transactional authority; row lock plus expected status rejects stale drag updates |

All board API saves require an owning-team field. Legacy project forms can still
infer ownership from the project and retain their existing project-member assignment
semantics. Existing leadership project-task authority is preserved; no new global
mutation privilege was introduced.

Related records are actual team-linked projects, meetings, documents and events.
Project visibility is checked separately. There is no direct team/CRM relation or
team-update table, so no fabricated CRM links, updates, progress or activity feed
were added. Education membership remains internal instructors and TAs.

## Verification results

- Full `pnpm stage2:test`: **118 tests passed in 25 files**, including all existing
  membership CRUD/report, authorization, CRM and workspace regressions.
- Final owning-team API validation assertion: `pnpm stage2:test tests/tasks-api.test.ts`
  passed again (2 tests).
- `pnpm typecheck`, `pnpm lint`, `git diff --check`: passed.
- `pnpm stage2:build`: passed, with the existing nonfatal ox/viem dynamic dependency
  warning. New CSS alignment compatibility warnings were corrected.
- Actual browser creation: new synthetic team persisted at its canonical URL,
  appeared in the directory and accepted an existing member through normal CRUD.
- Actual browser task creation from the board and a column, assignment, description/
  status editing, filters, no-match state and task deep-link reload passed.
- Actual native drag to In progress returned HTTP 200; reload retained the status.
  Drag to Done also persisted after reload. Keyboard panel editing persisted Blocked.
- Enter opens task details; Shift+Tab wraps inside the panel; Escape closes and
  returns focus to the task button. A fallback focuses the board heading if the
  triggering card leaves the filtered result. Touch users can use the status selector.
- Directory and all four detail tabs checked at 320, 390, 768, 1024 and 1440px without
  document horizontal overflow. Kanban intentionally scrolls inside its labeled,
  focusable region. Mobile task panel had no internal horizontal overflow.
- Screenshots wait for fonts and entry animations; only Next.js dev tooling is hidden.
  Captures were visually inspected. Two browser hydration warnings showed the
  automation-injected `caret-color: transparent` attribute on search fields, not a
  mismatch in application data. One typecheck during Next dev regeneration saw an
  incomplete generated route-type file; subsequent typecheck and build passed.

Synthetic demo fixtures: `Demo Team Workspace` and two manually created tasks remain
for administrator review. Temporary Avery membership and the task assignment were
removed through normal controls after captures. The Stage 2 membership report was
verified back at **2 assignments / 2 members / 1 lead**, with Casey unassigned.
Populated screenshots show the earlier verification state with Avery assigned.

## Actual browser screenshots

| View | Light | Dark |
| --- | --- | --- |
| Teams directory | [Light](teams-directory-light.png) | [Dark](teams-directory-dark.png) |
| Team Overview | [Light](teams-detail-light.png) | [Dark](teams-detail-dark.png) |
| Team Board | [Light](teams-board-light.png) | [Dark](teams-board-dark.png) |
| Task detail panel | [Light](teams-task-panel-light.png) | [Dark](teams-task-panel-dark.png) |
| Mobile Team Overview | [Light](teams-detail-light-mobile.png) | [Dark](teams-detail-dark-mobile.png) |

Also captured [team creation](teams-create-light.png),
[mobile board](teams-board-dark-mobile.png) and
[mobile task panel](teams-task-panel-dark-mobile.png).

## Remaining limitations and next slice

- No dependencies, within-column ranking, realtime collaboration, task audit feed,
  or manual team-update domain. Card order is stable by creation timestamp and ID.
- Legacy In review tasks are shown under In progress with an explicit In review
  badge and explanatory note; their persisted state and approval workflow are retained.
- Native pointer dragging is supplemented by the task status form for keyboard/touch.
- Directory search/filtering runs over the already permission-scoped SQL result;
  server pagination is not introduced in this slice.
- Migration requires existing task projects to have real teams. It safely fails
  rather than inventing ownership for legacy tasks whose projects have no team.
- This was a focused accessibility check, not a full audit.

Recommended next slice: review Teams and the board with representative authorized
members, then, after approval, reuse the same task rows/services in Project Boards
and My Work. No Projects or My Work implementation was begun. No commit, push or
deployment was performed.
