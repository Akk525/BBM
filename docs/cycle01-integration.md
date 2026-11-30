# Cycle 01 · Project execution and board meeting integration

## Scope and repository state

The integration worktree is `/Users/aditya/Projects/BUM-integration-cycle-01` on
`integration/cycle-01`. It starts at reviewed Slice 03
`2f1d8abd8ee73f1b5637a70494a6b6854ecc75d4` and incorporates the reviewed Slice 04
changes from `10e656bc4ebbd60ec1dd3840eb2e240611f3726e`. Both feature worktrees
were checked clean at their original tips. The shared baseline and `develop` are
`b2c4a09627b8056f9b671a505dbcf8bf52807637`. Tracked Stage 2 materials and the
four ignored artifacts in the primary checkout were preserved.

Reviewed both implementation reports, the Codex read-only assessment, and the
approved corrective findings supplied for this cycle. A separate Claude
assessment document was unavailable in the reviewed repository objects and
project documentation. The approved corrective list governed implementation.

The isolated guard profile uses app port 3005, PostgreSQL 16 on 55486, private
demo and test purpose/profile markers, separate credentials, a replay role, and
an independent authentication-state secret. Both ports were free at preflight.
All live checks used this profile and synthetic data. The running Google Doc
remained intact and unsynchronized.

## Corrective resolution matrix

| Finding | Resolution |
| --- | --- |
| Project-only task traversal leaked confidential tasks | Both project and vertical task read scopes compose the canonical confidentiality check. Full task projections redact source fields when the source meeting is inaccessible. Task counts, milestone rows and choices use filtered rows. |
| Restricted tasks could be linked to milestones | Association reads and writes enforce publication-first eligibility. The same-project composite keys remain, and a database guard rejects restricted junction inserts. No restricted task IDs are emitted by project-scoped association audits. |
| Identifier and participation removal signals | Existing task authority precedes stale or scope-specific feedback. Hidden and unknown IDs had equivalent unavailable response content. Independent acceptance observed a timing difference under project lock contention, addressed during acceptance closure. Blocked vertical removal uses one generic message and preserves the participation FK. |
| Hidden relationship edits | Task edits preserve their stored origin. Decision edits preserve existing links unless the actor explicitly changes an independently readable relationship. Context reads and commands separately check vertical or project access. |
| Operations capability overlap | Board read, management, task creation and publication use separate policy functions. Active Operations leads manage meetings, while ordinary Operations members retain read-only board access. |
| Stale publication and author metadata | Publication binds the canonical ID and version, project, responsible vertical and assignee under lock. The form starts with blank public fields and requires confirmation. The trigger enforces restricted creation, immutable provenance and publication metadata, and one-way publication. A later audience change requires a fresh version and explicit confirmation and is audited. |
| Supersession and historic review gaps | Supersession survives archival, and authorized links target the correct meeting and decision anchor. New decisions need a rationale. Reviews preserve the task UUID, archived visibility in history, and status-at-review. |
| Carryover eligibility | Choices and commands use earlier authorized origin or review evidence. Unrelated tasks, same-meeting origins, and future origins cannot be reviewed. Existing reviewed dependencies prevent meeting date changes through the canonical writers. |
| Revoked assignees and attendance audits | Losing board access hides restricted work immediately on subsequent requests, retains its assignment, and flags it for authorized managers with task read access. Same-status attendance writes are no-ops. Board task approval, archival, publication and audience changes are audited transactionally. |
| Inconsistent reads and lock inversion | Meeting detail, directory and decision traversals use repeatable-read authorization snapshots. Project, task and meeting operations use a compatible lock order. |
| UI and documentation | Record-specific accessible names, progress heading hierarchy, evidence link new-tab notice, clearer publication and archived-review states. ADR 0004 supersedes the outdated portions of ADR 0003. MVP, domain model and AGENTS.md reflect the accepted board and task policies. |

## Authorization

Capabilities assume an active account. A meeting or project relationship confers
no implied access. Restricted task access also requires ordinary task scope.

| Actor | Read board | Manage board records and reviews | Create board tasks | Publish | Read project milestones |
| --- | --- | --- | --- | --- | --- |
| Administrator | Yes | Yes, with linked-target checks | With ordinary task authority | With ordinary task authority | Yes |
| Leadership | Yes | Yes, with linked-target checks | Existing project scope or responsible-vertical lead | With ordinary task authority | Yes |
| Operations lead | Yes | Yes, with linked-target checks | No by virtue of Operations role | No by virtue of Operations role | With project access |
| Operations member | Yes | No by virtue of Operations role | No | No | With project access |
| Project contributor | Board access requires a separate qualifying role | Board management requires a separate qualifying role | No by virtue of project role | No by virtue of project role | On the assigned project |
| Attendee or unauthorized member | No by virtue of attendance | No by virtue of attendance | No | No | With a separate project grant |

Project administrators and explicit project leads manage milestones and outcomes.
Those same roles and contributors may publish progress updates. Published board
tasks follow the ordinary project or vertical task audience, with provenance
protected by separate meeting authorization.

## Migration and lock order

Accepted migration `0011_project_execution.sql` retained SHA-256
`1b23bc79d8d8771d43254e3a47a2fe27638be4c4335d5308a5429f0f189f7075` and snapshot ID
`05cf6604-6135-49d6-9cd4-4d3ec8b8b1aa`. Final `0012_slice04_board_meetings.sql` was
generated from that snapshot and has SHA-256
`4e122252a4153ceb12e917a1aa26cb5654871b675cee2f1c2edd94a8d907b076`.
The provisional migration is excluded from the integration worktree and was
never applied to its databases. A final constraint review found that PostgreSQL
could accept publication metadata on an ordinary task through SQL null
semantics. Final generation makes both branches of the publication consistency
check two-valued. The previous synthetic browser profile was set aside and the
guarded integration databases were provisioned fresh before applying final SQL.

The five handwritten triggers cover immutable meeting scope, board task origin
and publication, decision lineage, review eligibility, and milestone publication
eligibility. Replay and migration tests check live trigger definitions, the
previous compatibility trigger, the initially deferred lead-participation FK,
and both task-participation and milestone pair constraints. Existing defaults
and historical IDs, timestamps, CRM relationships, meetings, decisions, tasks,
and Slice 03 execution rows survive upgrades.

Acquire project rows in UUID order, then relevant active actor and target member
rows in UUID order, then the canonical task, then meeting rows in UUID order
where more than one is needed, then relation rows. Context project links lock
their project before taking the meeting lock needed by the FK. Review writes
lock the task and then meeting rows. Publication acquires the canonical task's
write scope first and the origin meeting afterward. Operations revocation uses
the member's exclusive lock so queued management mutations recheck the grant.
Confidential reads use a request snapshot and subsequent requests re-resolve
authorization.

## Verification

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Passed. |
| `WORKTREE_PG_BIN=/opt/homebrew/opt/postgresql@16/bin pnpm worktree:db provision` | Created the isolated integration cluster on 55486. |
| `pnpm worktree setup` | Applied `0000` through `0012` to marked integration databases and installed synthetic demo identities. |
| `pnpm worktree test` | 195 passed across 34 files. This includes the 184 combined existing tests, ten new security/integration tests, and a new migration ancestry/hash test. |
| `pnpm worktree replay` | 13 applied migrations, 31 application tables, exact applied SQL hashes and journal order checked on a fresh disposable database. |
| `pnpm worktree generate --name cycle01_drift_check` | No schema changes. |
| Populated upgrade tests | Existing 0010 fixture upgraded through 0012. Accepted 0011 fixture retained milestones, junction rows, updates and outcomes. Comparisons normalize only named additive board columns and separately assert their defaults. |
| `pnpm typecheck`, `pnpm lint`, `git diff --check HEAD` | Passed. |
| `pnpm worktree build` | Passed with the existing nonfatal ox/viem dependency warning. |

## Residual risks and limits

- A manager can observe that a vertical removal failed. The result does not
  disclose whether the blocking dependency is a visible, confidential or
  archived task. Success when no dependency exists remains distinguishable
  because the FK must preserve task integrity.
- A user with publication authority reviews the public text. Once disclosed,
  content can be remembered or copied. Source redaction and irreversible
  publication do not remove that consequence.
- Existing generic activity storage remains in use. Any future audit reader
  must independently authorize every referenced project, task, meeting or
  decision before returning events or counts. Current CRM activity reads remain
  scoped to CRM subjects.
- Separate reads already in flight use their authorization snapshot. Browser
  sessions and test fixtures are synthetic. The guarded integration cluster is
  reserved for independent review.

## Browser verification and screenshots

Ran the guarded app with `pnpm worktree dev` on port 3005. Chrome via Playwright
used isolated contexts and integration-only synthetic sessions. Browser checks
passed for all six roles. The project contributor was checked both before and
after publication. Screenshots came from the initial isolated browser profile,
before the final database-only fix for nullable publication metadata. The corrected
constraint is part of implementation commit `3de9746`. The replacement profile
verified the final database. Claude subsequently repeated the browser workflow on
the final schema at reviewed commit `3644cf4` and observed no behavioral difference.

| Browser role | Verified behavior |
| --- | --- |
| Administrator | Publication title and description start blank, and confirmation starts unchecked. Published the reviewed title and associated the same canonical UUID with a milestone through the project UI. |
| Leadership | Board task creation and publication controls are present. Historical review shows the archived task and original review status. The supersession link navigates to the archived successor in its meeting. |
| Operations lead | Meeting, attendance and decision controls are present. Board task creation and publication controls are absent. Keyboard Enter opens the decision form, focus moves to its first field, and Escape restores focus. |
| Operations member | Board meeting is readable with read-only controls. Unrelated project tasks stay hidden. |
| Project contributor | Restricted content, identifiers and task counts stay hidden before publication. After publication the milestone link focuses the canonical task row, the task count includes the task, and the rendered page omits the origin and previous confidential wording. |
| Unauthorized member recorded as attending | Meeting directory and direct record navigation do not reveal board content. |

The project and meeting views had no steady-state horizontal overflow at 320,
390, 768, 1024 and 1440 px. Light and dark themes were verified. The temporary
browser session files were removed and the local dev server stopped.

- [Administrator publication preview](design-review/cycle01-admin-publication-light.png)
- [Leadership review and archived successor](design-review/cycle01-leadership-history-dark.png)
- [Operations lead management and keyboard focus](design-review/cycle01-operations-lead-light.png)
- [Operations member on mobile in dark mode](design-review/cycle01-operations-member-mobile-dark.png)
- [Project contributor after publication](design-review/cycle01-contributor-project-light.png)

## Complete file inventory

Paths changed relative to the shared baseline, including the two slices and the
integration verification artifacts.

- `AGENTS.md`
- `app/api/tasks/route.ts`
- `app/components/form-dialog.tsx`
- `app/components/meeting-forms.tsx`
- `app/components/project-execution.tsx`
- `app/components/workspace-form.tsx`
- `app/components/workspace-forms.tsx`
- `app/meeting-actions.ts`
- `app/meetings/[meetingId]/page.tsx`
- `app/meetings/page.tsx`
- `app/project-execution-actions.ts`
- `app/projects/[projectId]/page.tsx`
- `app/teams/[teamId]/team-board.tsx`
- `app/work/page.tsx`
- `app/workspace-actions.ts`
- `app/workspace-design.css`
- `db/migrations/0011_project_execution.sql`
- `db/migrations/0012_slice04_board_meetings.sql`
- `db/migrations/meta/0011_snapshot.json`
- `db/migrations/meta/0012_snapshot.json`
- `db/migrations/meta/_journal.json`
- `db/schema/index.ts`
- `db/schema/meetings.ts`
- `db/schema/project-execution.ts`
- `db/schema/workspace.ts`
- `docs/cycle01-integration.md`
- `docs/design-review/cycle01-admin-publication-light.png`
- `docs/design-review/cycle01-contributor-project-light.png`
- `docs/design-review/cycle01-leadership-history-dark.png`
- `docs/design-review/cycle01-operations-lead-light.png`
- `docs/design-review/cycle01-operations-member-mobile-dark.png`
- `docs/design-review/slice03-project-dark.png`
- `docs/design-review/slice03-project-light.png`
- `docs/design-review/slice03-project-mobile-dark.png`
- `docs/design-review/slice03-update-dialog-dark.png`
- `docs/design-review/slice04-actions-light.png`
- `docs/design-review/slice04-assignee-my-work-light.png`
- `docs/design-review/slice04-carryover-light.png`
- `docs/design-review/slice04-decisions-dark.png`
- `docs/design-review/slice04-directory-light.png`
- `docs/design-review/slice04-directory-mobile-dark.png`
- `docs/design-review/slice04-meeting-dark.png`
- `docs/design-review/slice04-meeting-light.png`
- `docs/design-review/slice04-meeting-mobile-dark.png`
- `docs/design-review/slice04-operations-readonly-dark.png`
- `docs/design-review/slice04-publish-dialog.png`
- `docs/design-review/slice04-publish-result-dark.png`
- `docs/local-worktrees.md`
- `docs/planning/adr/0004-board-meeting-authorization.md`
- `docs/planning/domain-model.md`
- `docs/planning/mvp.md`
- `docs/slice03-project-execution.md`
- `docs/slice04-board-meetings.md`
- `lib/authz/board.ts`
- `lib/authz/policy.ts`
- `lib/authz/team-admin.ts`
- `lib/meetings/review-integrity.ts`
- `lib/meetings/service.ts`
- `lib/tasks/project-scope.ts`
- `lib/tasks/service.ts`
- `lib/tasks/visibility.ts`
- `lib/testing/worktree-profile.ts`
- `lib/workspace/audit.ts`
- `lib/workspace/presentation.ts`
- `lib/workspace/project-execution-validation.ts`
- `lib/workspace/project-execution.ts`
- `lib/workspace/service.ts`
- `lib/workspace/validation.ts`
- `scripts/slice01-replay.ts`
- `tests/board-meetings-migrations.test.ts`
- `tests/board-meetings-surfaces.test.ts`
- `tests/board-meetings.test.ts`
- `tests/cycle01-integration.test.ts`
- `tests/project-crm-migrations.test.ts`
- `tests/project-execution.test.ts`
- `tests/project-migrations.test.ts`
- `tests/project-participation.test.ts`
- `tests/workspace-modules.test.ts`

## Verified integration commit

`3de97467856898d9e5fd398c7452ba389410d9de` contains the verified application, tests, architecture updates and final
migration. This report and the five browser captures are recorded in the following
documentation commit.
