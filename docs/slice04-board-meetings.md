# Slice 04: board meetings and decisions

Status: **accepted and merged** through [Cycle 01](cycle01-acceptance-closure.md). The provisional
migration described in §5 became the final `0012_slice04_board_meetings`. The rest of this report
describes the slice as submitted, from baseline `b2c4a09`.

## 1. Implementation summary

An authorized board member can now run a board meeting from one page:

- Create an organization-level board meeting (no owning vertical) with title, date and time,
  status, agenda, notes or summary, and links to the running minutes document and the
  meeting's section.
- Record attendance (present / remote / excused / absent) for canonical members.
- Record decisions with description, rationale, decision date, responsible vertical and
  related project, and supersede earlier decisions without overwriting them.
- Create action items as canonical `project_task` rows with responsible vertical, optional
  project, eligible assignee, priority, status and due date. They start **restricted**.
- Explicitly **publish** an action item to its ordinary project or vertical audience, with a
  dialog showing exactly which fields become visible and allowing the title and description to
  be revised first.
- Review outstanding, blocked, overdue and completed action items from earlier board meetings.
  The review is recorded on the later meeting without cloning the task or changing its status.
- Record which verticals and projects a meeting discussed.
- Retrieve historical decisions with their meeting, scope, decision date and current or
  superseded state from the Decisions register.

Vertical meetings keep their existing behaviour and team scope, and they also gain an agenda
and attendance. Members receive published action items through the existing task views (My
Work, project detail, vertical Kanban, Home, task API), backed by the same task row.

## 2. Updated ontology

```text
workspace_meeting  kind = vertical | board            (existing table, extended)
  vertical: team_id NOT NULL, status NULL             (unchanged semantics)
  board:    team_id NULL,     status scheduled|held|cancelled
  + agenda, minutes_url, minutes_section_url (http/https only)

workspace_meeting --< workspace_meeting_attendee >-- member   status present|remote|excused|absent
workspace_meeting --< workspace_meeting_team     >-- team     (discussed verticals, board only)
workspace_meeting --< workspace_meeting_project  >-- project  (discussed projects, board only)

workspace_decision                                    (existing table, extended)
  meeting_id (origin, immutable) + description, decided_on, team_id?, project_id?
  supersedes_decision_id? -> workspace_decision  (UNIQUE, not self, same scope, immutable)
  "superseded" is derived: another active decision supersedes it.

project_task                                          (existing canonical task, extended)
  meeting_id = ORIGIN meeting (stable)
  board_visibility NULL | restricted | published, published_at, published_by

meeting_task_review (meeting_id, task_id) PK          later REVIEW of an existing task
  status_at_review, reviewed_by, reviewed_at          (board meetings; never the origin meeting)
```

All relationships are typed tables with real foreign keys and composite primary keys. No
polymorphic link table was introduced. None of these rows grants access to either end.

**Supersession over status.** `superseded` is derived from the typed lineage rather than stored,
so it cannot drift. Decision corrections (fixing wording) remain possible and are audited by
field name. A change of direction is recorded as a new decision.

## 3. Meeting and task confidentiality model

### Board meetings

Board meeting content is readable only by board readers (§4). Decisions inherit their
meeting's scope. Directory counts, decision counts and attendee counts are computed only over
meetings already filtered in SQL. Unauthorized detail requests return 404. Board meetings are
excluded from the generic team-content path (`getContent`, `archiveContent`, `saveMeeting`), so
legacy routes cannot reach them.

### Restricted versus published action items

| State | Stored as | Who can read the task | Source meeting visible to |
| --- | --- | --- | --- |
| Ordinary task | `board_visibility IS NULL` | Existing project or vertical task scope (unchanged) | Vertical-meeting readers, as before |
| Restricted board item | `restricted` | Existing task scope **AND** board read authority | Board readers |
| Published board item | `published` | Existing task scope (unchanged) | Board readers only |

- Board-origin tasks always start `restricted` (service default plus database trigger).
- A restricted item can be assigned only to an active board reader who also satisfies the
  normal assignment rule (project Lead or Contributor, or vertical member). This avoids
  invisible assignments: assignment never grants meeting access.
- Publication (`publishBoardTask`) requires board management **and** the existing task-write
  authority, re-checked in the transaction with project-first locking. It sets `published`,
  `published_at` and `published_by`, and may replace the title and description. It is
  **one-way** (enforced by trigger) and keeps the task ID.
- Fields that become visible: title, description, responsible vertical, project, assignee,
  status, priority and due date. These stay restricted: the source meeting and its title,
  agenda, notes, attendees, decisions and other action items.
- **Provenance redaction**: for viewers who cannot read the source meeting, every task
  projection nulls `meetingId`, `boardVisibility`, `publishedAt` and `publishedBy`, so a
  published task is indistinguishable from an ordinary one. This applies in
  `listTasks` (project detail, My Work approvals, Home, Calendar, meetings register),
  `readableTasks` (vertical Kanban, task API, `getTask`, My Work) and meeting-scoped queries.
  The redaction also fixes a pre-existing gap where a vertical meeting's ID was exposed to
  project readers outside that vertical.
- A filter by meeting is applied only when the viewer can read that meeting.
- The origin meeting is immutable for board-origin tasks. Editors who cannot see it submit an
  empty `meetingId`; the service keeps the stored origin, and a trigger rejects direct changes.
- Every task write path (`saveTask`, status, archive, approve, publish) rejects restricted
  tasks for actors without board read authority.

### Shared predicate

`lib/tasks/visibility.ts` defines one confidentiality predicate and one source-visibility
predicate, layered on the existing project or vertical scope (`taskReadScope`). It never widens
access.

## 4. Authorization matrix

Board read = administrator, leadership, or member of the vertical with stable slug
`operations-partnerships` (any role), matching the existing CRM identity. Board management =
administrator or leadership (ADR 0003 §2: "Leadership/administrator creates and edits in
V1"). **Operations membership is read-only.** This is a conservative choice for review.

| Actor | Read board meeting, decisions, attendance | Manage board meeting, attendance, decisions, reviews, context, archive | Create board action item | Publish | Read restricted task |
| --- | --- | --- | --- | --- | --- |
| Administrator | Yes | Yes | Yes (existing task authority) | Yes | Yes |
| Leadership | Yes | Yes | Project tasks yes; vertical-only tasks only as that vertical's lead | Yes, with task-write authority | Yes |
| Operations member or lead | Yes | No | No | No | Only if also in the task's normal scope |
| Project Lead or Contributor | No | No | No | No | No (published: yes) |
| Vertical lead or member | Vertical meetings of their vertical only | Vertical meetings (creator, lead, admin), unchanged | No | No | No (published: yes) |
| Recorded attendee | **No** (attendance grants nothing) | No | No | No | No |
| Assignee of a published task | Task only, **never** the meeting | No | No | No | n/a |
| Archived or unknown | No | No | No | No | No |

Revoking Operations membership or leadership takes effect on the next request. Mutations
re-resolve the principal inside the transaction.

## 5. Migration and backfill

- **Provisional file**: `db/migrations/0011_slice04_board_meetings_provisional.sql`, snapshot
  `meta/0011_snapshot.json`, journal entry index 11. **This is not final migration 0012.** It
  intentionally collides with Codex's 0011 and must be regenerated after Slice 03 is accepted.
- Migrations 0000–0010 are byte-for-byte unchanged.
- **Backfill: defaults only.** Existing meetings become `kind = 'vertical'` with empty agenda and
  NULL status and links. Existing decisions get an empty description and NULL date, vertical,
  project and lineage. Existing tasks get NULL board visibility. No board meetings, statuses,
  decision dates or document links are invented. Legacy decision dates display their creation
  date as a fallback, but it is not stored. IDs and timestamps are preserved.
- **Handwritten SQL (must be carried into the regenerated 0012)**:
  1. `workspace_meeting_kind_guard`: meeting kind is immutable.
  2. `project_task_board_origin_check`: board-origin tasks require board visibility,
     vertical-origin tasks cannot have it, board-origin provenance is immutable, and
     publication is one-way.
  3. `workspace_decision_lineage_check`: decision origin and supersession are immutable, and
     supersession stays within the same confidentiality scope (meeting kind and vertical).
  4. `meeting_task_review_check`: reviews are on board meetings and never on the task's origin
     meeting.

  Functions use `"public".` qualification, consistent with Slice 01.
- The generated CHECK constraints (`workspace_meeting_kind_scope`, URL checks,
  `task_board_visibility_origin`, `task_board_publication_consistent`,
  `workspace_decision_not_self_superseding`, the unique supersession constraint) are in the
  Drizzle snapshot.
- Slice 01's compatibility trigger and deferred lead FK are preserved and asserted by the new
  replay test.

### Reconciliation procedure after Slice 03 lands

1. Rebase onto the accepted integration branch, delete the provisional `0011_*` SQL, its
   snapshot and its journal entry, and keep Codex's 0011.
2. Resolve schema conflicts in `db/schema/workspace.ts` (expected around `project_task`).
3. Run `pnpm worktree generate --name slice04_board_meetings` to produce `0012` from the 0011
   snapshot.
4. Append the four handwritten trigger blocks above to `0012`.
5. Update `tests/board-meetings-migrations.test.ts` (it locates the migration by tag substring
   `slice04_board_meetings`) and re-run replay, populated upgrade, drift check and the full
   suite.

## 6. Audit behaviour

All audits use `recordWorkspaceActivity` inside the mutation transaction. The helper now accepts
subject types `meeting` and `decision`, plus an optional list of changed free-text **field
names** (values are never stored).

| Mutation | Subject | Verb | Payload (identifiers and codes only) |
| --- | --- | --- | --- |
| Board meeting created / edited / archived | meeting | `created` / `updated` / `archived` | kind, status, held-at; names of changed text fields |
| Attendance recorded / removed | meeting | `attendance_recorded` / `attendance_removed` | member ID, status |
| Vertical / project discussed | meeting | `vertical_linked` / `project_linked` / `*_unlinked` | team or project ID |
| Decision created / corrected / archived | decision | `created` / `updated` / `archived` | meeting, team, project, lineage IDs; text field names |
| Decision superseded | decision (earlier) | `superseded` | superseding decision ID |
| Board action item created | meeting | `action_item_created` | task ID, `restricted` |
| Task published | meeting | `task_published` | task ID, restricted → published; edited field names |
| Task reviewed / review removed | meeting | `task_review_added` / `task_review_removed` | task ID, status at review |

Board provenance is audited under the confidential **meeting** subject, not in the task's own
trail, so task readers learn nothing about the source. The task's own `created` audit is
unchanged (team, project, assignee). Tests inject audit failures for nine mutation variants and
verify full rollback. No notes, agendas, titles, URLs or names appear in any payload. No audit
read surface was added.

Concurrency: meeting commands lock the actor's member row (share), then the meeting row
(update). Task commands keep Slice 01's order (projects → members → task) and only share-lock
the meeting afterwards, so the orders are compatible. Queued writes after a concurrent
leadership demotion are denied (tested for decision, meeting creation and publication, with an
assertion that the write actually waited on the lock).

## 7. Shared-file changes

| Area | Files | Change |
| --- | --- | --- |
| Schema | `db/schema/workspace.ts` | Meeting kind, status, agenda, links, nullable `team_id`; decision fields and lineage; task board visibility columns, checks, meeting index |
| Schema | `db/schema/meetings.ts` (new), `db/schema/index.ts` | Attendee, discussed-vertical, discussed-project and review tables; export |
| Migrations | `0011_slice04_board_meetings_provisional.sql`, `meta/0011_snapshot.json`, `meta/_journal.json` | Provisional |
| Authorization | `lib/authz/board.ts` (new) | Board read and manage policy, meeting scope, transactional meeting authorization. `policy.ts` unchanged |
| Task services | `lib/workspace/service.ts` | `saveTask` board-origin rules; restricted write guard; `listTasks` confidentiality and redaction; `listMeetings` scope; generic content limited to vertical meetings; `lockedTask` exported; decision functions moved out |
| Task services | `lib/tasks/service.ts`, `lib/tasks/visibility.ts` (new) | Shared read scope, transactional readability, redaction, per-vertical `canEdit`, `listAssignedTasks` / `listMeetingTasks` / `listReadableTasks` |
| Shared workspace | `lib/workspace/audit.ts`, `validation.ts`, `presentation.ts` | Subject types and text-field names; meeting, decision, attendance, context, review and publish inputs; `taskHref` |
| Domain | `lib/meetings/service.ts` (new) | Meeting, decision, attendance, context, review and publication service |
| Adapters | `app/meeting-actions.ts` (new), `app/workspace-actions.ts`, `app/api/tasks/route.ts` | Thin actions; decisions and meeting archive routed to the meeting service; API returns 400 for all `Assign …` rules |
| Shared UI | `app/components/workspace-forms.tsx` | Vertical meeting form gains agenda; old `DecisionForm` replaced by `meeting-forms.tsx` |
| Pages | `app/meetings/*`, `app/work/page.tsx` | Directory, detail; My Work lists vertical-only assigned tasks too |
| CSS | `app/workspace-design.css` | Appended scoped `.meeting-*`, `.publish-scope`, `.page-actions` rules using existing tokens |
| Tests | `tests/project-migrations.test.ts`, `tests/project-crm-migrations.test.ts`, `tests/workspace-modules.test.ts` | Historical replay comparisons ignore exactly the three new nullable task columns; decision imports moved. Assertions otherwise unchanged |

No navigation, global tokens, `globals.css`, `db/client.ts`, seeds or accepted migrations were
changed.

## 8. Integration dependencies and expected conflicts

- **Landing order:** Slice 03 (Codex) first, then Slice 04 reconciled and regenerated as 0012.
- **`db/schema/workspace.ts` / `project_task`: high risk.** Slice 03 milestones or progress
  likely add task columns. Both edits are additive; merge both column sets and constraints.
- **`lib/workspace/service.ts` (`saveTask`, `listTasks`, `lockedTask`): medium–high risk.** Any
  new Slice 03 task read or write path must apply `taskConfidentialityScope`,
  `taskSourceVisible` and `redactTaskProvenance`, and call the restricted guard in
  `authorizeTaskWrite`. **This is the main correctness dependency for Codex.**
- **`lib/tasks/service.ts`:** new task views should use `taskReadScope`.
- **`app/work/page.tsx`, project page, `workspace-forms.tsx`, `workspace-design.css`:** textual
  conflicts are possible; resolve by keeping both changes.
- **Migration journal/snapshot:** conflicts by design; resolve with the reconciliation
  procedure in §5.

## 9. Verification commands and actual results

All commands were run from the assigned worktree with `WORKTREE_PG_BIN` set, against the Claude
profile only (PostgreSQL 55485, app 3004).

| Command | Result |
| --- | --- |
| `pnpm worktree test` (baseline, before changes) | 29 files, 143 tests passed |
| `pnpm worktree migrate` | Applied the provisional migration to the Claude demo and test DBs |
| `pnpm worktree test` (final) | **32 files, 170 tests passed** |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed (172 files) |
| `git diff --check` | Passed |
| `pnpm worktree replay` | Fresh database replay passed: **12 migrations, 27 public tables**; temporary DB removed |
| `pnpm worktree generate --name drift_check` | "No schema changes, nothing to migrate" (no drift) |
| `pnpm worktree build` | Passed; only the existing nonfatal ox/viem dynamic-dependency warning |

New tests (27):

- `tests/board-meetings.test.ts` (23): vertical meeting preservation and legacy constraints;
  board creation authority; read restrictions on names, links, counts and decisions, plus live
  Operations revocation; attendance without access and with privacy-safe audits; decision
  confidentiality, project redaction for Operations readers, supersession lineage,
  double-supersession and cross-scope rejection (service and trigger), immutable origin;
  canonical restricted task creation, assignment and authority rules; confidentiality on every
  task surface before and after publication, provenance redaction, hidden-origin preservation
  on saves, one-way publication and immutable provenance at the DB level; carryover reviews in
  multiple meetings without cloning or status changes; discussion links without access;
  archival; audit rollback for seven meeting mutations plus publication and review; queued
  writes denied after concurrent revocation (3); no confidential text in audits.
- `tests/board-meetings-surfaces.test.ts` (2): server-rendered meeting detail for board readers
  and 404 for an attending ordinary member; Meetings (three tabs), My Work, Home, Calendar and
  Project pages plus `POST /api/tasks` show no board names, IDs or markers before and after
  publication, while the published task appears with redacted provenance.
- `tests/board-meetings-migrations.test.ts` (2): fresh replay; populated 0010 upgrade comparing
  every pre-existing column of meetings, decisions, tasks and activity exactly, default-only
  backfill, legacy writers, empty new tables, all expected triggers, and Slice 01's deferred FK.

A mutation check that disabled the confidentiality predicate made the task-surface test fail as
expected; the code was then restored.

### Browser verification

The Claude in Chrome extension was not connected, so verification used local headless Chrome
driven over the DevTools protocol (scratch script, not committed) with an **isolated temporary
profile**, against the dev server on port 3004 reached as `localhost`. Using `localhost`
rather than `127.0.0.1` keeps cookies apart from the 3003 instance. Synthetic sessions were
inserted only into the Claude demo DB for the seeded synthetic members.

As Demo Administrator, entirely through the UI: created project "Demo Slice 04 Sponsor
Portal" and granted Demo Avery Contributor; created "Demo October board meeting" with synthetic
`docs.example.com` minutes links; recorded three attendees; recorded a decision; created two
restricted action items; linked a discussed vertical and project; published one item; created
"Demo November board meeting" and reviewed the October item; superseded the October decision;
assigned the published task to Avery from the project task editor.

Results:

- Demo Blake (Operations lead): sees the board meeting read-only with no management controls,
  and no action items, because he cannot read the project.
- Demo Avery (Development member, attendee, assignee): no board meetings, decisions, names or
  "Restricted"/"Published" markers on Meetings (all tabs), Home or Calendar. The published task
  appears in My Work, Home and the project. The meeting URL returns 404.
- Demo Casey (attendee only): 404 and no title leakage.
- Keyboard: Enter opens Record decision, New action item and Publish dialogs with focus on the
  first field; Tab advances; Escape closes and returns focus to the trigger. Attendance
  selects have accessible labels.
- No horizontal overflow at 320, 390, 768, 1024 or 1440 px. Light and dark modes reviewed.
- Fixes made during browser review: empty choice forms are hidden, and the discussion add
  buttons were made compact.

## 10. Screenshots

Synthetic records only. Next.js dev tooling hidden, except in the publish dialog capture.

- [Board meeting, light](design-review/slice04-meeting-light.png)
- [Board meeting, dark](design-review/slice04-meeting-dark.png)
- [Board meeting, mobile dark](design-review/slice04-meeting-mobile-dark.png)
- [Publish dialog](design-review/slice04-publish-dialog.png)
- [After publication, dark](design-review/slice04-publish-result-dark.png)
- [Carryover review in the November meeting](design-review/slice04-carryover-light.png)
- [Operations read-only view, dark](design-review/slice04-operations-readonly-dark.png)
- [Assignee My Work, light](design-review/slice04-assignee-my-work-light.png)
- [Meetings directory, light](design-review/slice04-directory-light.png)
- [Decisions register, dark](design-review/slice04-decisions-dark.png)
- [Action items register, light](design-review/slice04-actions-light.png)
- [Directory, mobile dark](design-review/slice04-directory-mobile-dark.png)

## 11. Known limitations and discrepancies for review

- **Planning discrepancy (ADR 0003):** the ADR makes board meetings org-visible by default and
  lets attendees read. AGENTS.md and the Slice 04 brief restrict board meetings to leadership
  and Operations and say attendance grants nothing. The newer instructions were implemented;
  ADR 0003 should be amended.
- **Planning discrepancy (MVP):** the MVP acceptance bar says "no one opens a Google Doc". Per
  the brief, the running document is kept and only linked. The MVP wording should be updated.
- **Standalone board action items need existing vertical-task authority** (administrator or that
  vertical's lead). Leadership without a vertical lead role can create project-linked items but
  not vertical-only ones. Widening this would change the existing task authorization contract,
  so it is reported rather than shortcut.
- Restricted items can only be assigned to board readers. Publish first to assign an ordinary
  member.
- Publication is one-way. If a published task's assignee later loses Operations access,
  nothing changes because published tasks follow the normal scope. If a restricted task's
  assignee loses board read, the task disappears from their views but the assignment is not
  cleared.
- Document registry: `workspace_document` is vertical-scoped (readable by all members of the
  owning vertical) and cannot represent board confidentiality, so minutes links are restricted
  meeting-level fields. No Google OAuth, Drive sync, parsing or ingestion.
- Carryover review and discussion links are board-meeting features only. Vertical meetings have
  agenda, attendance, decisions and action items.
- Attendance accepts members only (no external contacts), consistent with V1.
- The minutes-document prefill reuses the most recent board meeting's link.
- The datetime input remains UTC, as in existing meeting forms.
- The decision project selector lists readable projects without pagination.
- No new activity feed or audit read UI. A future feed must authorize meeting subjects with
  `scopeReadableMeetings`.
- The synthetic Slice 04 demo records remain in the Claude demo database for review.

## 12. Complete file inventory

New:
- `db/schema/meetings.ts`
- `db/migrations/0011_slice04_board_meetings_provisional.sql`, `db/migrations/meta/0011_snapshot.json`
- `lib/authz/board.ts`, `lib/meetings/service.ts`, `lib/tasks/visibility.ts`
- `app/meeting-actions.ts`, `app/components/meeting-forms.tsx`
- `tests/board-meetings.test.ts`, `tests/board-meetings-surfaces.test.ts`, `tests/board-meetings-migrations.test.ts`
- `docs/slice04-board-meetings.md` and the 12 `docs/design-review/slice04-*.png` screenshots

Modified:
- `db/schema/workspace.ts`, `db/schema/index.ts`, `db/migrations/meta/_journal.json`
- `lib/workspace/service.ts`, `lib/workspace/audit.ts`, `lib/workspace/validation.ts`, `lib/workspace/presentation.ts`, `lib/tasks/service.ts`
- `app/workspace-actions.ts`, `app/api/tasks/route.ts`
- `app/meetings/page.tsx`, `app/meetings/[meetingId]/page.tsx`, `app/work/page.tsx`
- `app/components/workspace-forms.tsx`, `app/workspace-design.css`
- `tests/project-migrations.test.ts`, `tests/project-crm-migrations.test.ts`, `tests/workspace-modules.test.ts`
