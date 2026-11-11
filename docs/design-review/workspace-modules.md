# Remaining reference views

Implemented the six remaining primary views from the supplied reference and added
them to the existing collapsible/responsive navigation. The approved shell,
Overview and Relationships foundation remains in place. No deployment or push.

## Views and working interactions

| View | Routes | Implemented |
| --- | --- | --- |
| My Work | `/work` | Assigned project tasks, due dates, priorities, status, completion/reopen, new assigned tasks; owned CRM follow-ups when authorized; project-manager task-review Approvals queue |
| Teams | `/teams`, `/teams/[teamId]` | Searchable/sortable directory, real member/project counts, leads, team members and authorized projects; administrator team creation and metadata editing; existing Administration link for membership CRUD |
| Projects | `/projects`, `/projects/[projectId]` | Search, team/status filters, sorting, real lead/updated metadata; project creation/editing, tasks and assignments, task status/edit/archive, explicit project access management, progress counts and project archival |
| Calendar | `/calendar`, `/calendar/[eventId]` | Real month/week/agenda views, Today/previous/next, day agenda, events, meeting dates and unfinished task deadlines, upcoming records; event create/edit/archive |
| Meetings & Decisions | `/meetings`, `/meetings/[meetingId]` | Meetings, Decisions and Action Items tabs; team filter/search/sort; meeting notes, decisions/rationale, linked project action tasks; create/edit/archive and related-record navigation |
| Documents | `/documents`, `/documents/[documentId]` | Team/type-filtered, sortable/searchable external-document registry; persisted descriptions/URLs, create/edit/archive, canonical details and Open document link |

Directories share compact rows, fine borders, understated badges, full-row native
record links and keyboard focus. Forms use focused dialogs, native validation,
pending states and inline server validation errors. Errors keep dialogs open so
users can correct inputs. New route groups have loading and retry/error states.

Navigation now follows Personal, Organization, Knowledge and Management, with
Settings/profile retained at the bottom. Existing CRM and Administration links
retain their capability checks. New list pages show only authorized records,
including honest empty states for users without assignments or data.

## Storage and permission boundaries

Added `db/migrations/0007_workspace_modules.sql`, its generated Drizzle snapshot
and journal entry. The migration creates project tasks, events, meetings,
decisions and document-link tables, enums, foreign keys, indexes and validation
constraints. Projects receive nullable due dates and an update timestamp; existing
timestamps are initialized from their creation timestamps rather than inventing
historical update activity. Existing rows and membership/CRM contracts are retained.

The migration was applied **only** to the already marked local synthetic demo
and disposable test databases. `pnpm stage2:migrate` verifies both markers before
migrating either; it does not seed/reset data. `pnpm stage2:generate` generates
migrations using the marked local configuration. Other environments need the
normal database migration step before deploying these routes.

- Existing authentication and authorization policies are unchanged.
- Teams are readable under the existing team policy. Team metadata creation and
  editing are administrator-only. Team identifiers stay immutable after creation
  because standing-team identifiers are used by existing CRM access rules.
- Project reads retain explicit project membership for ordinary members. Team
  membership alone does not grant project access or disclose project counts.
- Project creation uses the existing creation policy; the creator receives an
  explicit project-lead membership. Project metadata/member management and tasks
  use the existing project policy helpers, rechecked inside write transactions.
- Assignees must be active, explicit project members. Removing project access
  clears that member’s task assignments; removing the last project lead is rejected.
- Events, meetings and documents use team-scoped reads. Leadership/admins and team
  leads can create; changes require administrator, creator or team-lead authority
  plus current read access. Reparenting across teams is rejected.
- Decisions inherit the parent meeting’s scope. Meeting-linked tasks require both
  project mutation permission and meeting read access. Action-item lists intersect
  the reader’s meeting and project scopes.
- Approvals review tasks in `in_review`; approval requires project-manager authority.
  This is an optional task-review queue, not a new organization access-approval system.
- Document URLs are HTTP/HTTPS links, not server-fetched resources. No upload UI,
  external notification controls or invented records were added.

## Main source changes

- `db/schema/workspace.ts`, `db/schema/organization.ts`, schema exports and migration.
- `lib/workspace/service.ts`: authorized reads, validation-backed transactional
  writes and relationships. `validation.ts`, `presentation.ts`, `page.ts` support it.
- `app/workspace-actions.ts`: same-origin/session-checked form actions and revalidation.
- `app/components/workspace-directory.tsx`: reusable scoped-row table, URL-backed
  local filtering/search/sort and native full-row links.
- `app/components/workspace-record.tsx`, `workspace-forms.tsx`, `workspace-form.tsx`:
  shared record composition, functional dialogs and error/pending handling.
- `app/components/form-state.tsx`, `form-dialog.tsx`: additive optional close-on-success
  handling; existing forms retain their original behavior.
- `app/components/app-shell.tsx`, `app/globals.css`: navigation and consistent module styles.
- Eleven new primary/detail routes plus route-group loading/error boundaries.
- `scripts/stage2.ts`, package scripts: marked local generation/migration commands.
- `tests/workspace-modules.test.ts`, `tests/ui-navigation.test.ts`: new-domain
  persistence, scope/revocation, hierarchy, validation, review and navigation coverage.

## Validation

| Check | Result |
| --- | --- |
| `pnpm stage2:test` | **106 passed, 22 files** |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `git diff --check` | Passed |
| `pnpm stage2:build` | Passed; existing ox/viem dynamic-import warning remains |

The suite includes all prior authentication, CRM, membership CRUD and SQL report
regressions. New tests verify explicit project scopes, live grant revocation,
cross-team read/write denial, mismatched project IDs, assignee eligibility,
last-lead protection, task-review permission, archived principals, date validation,
database event time-order constraints and safe external-document URLs.

Actual browser verification covered:

- All six primary pages in both themes at 1440 and 390px; extra overflow checks at
  320, 768 and 1024px. No page-level horizontal overflow in the checked matrix.
- Four new detail types in both themes at desktop/mobile widths.
- Mobile navigation contains all nine authorized primary destinations, closes on
  navigation, and reaches the selected route. Desktop collapse remains 60px.
- Project/task creation, assignment, completion/reopen and reload persistence.
- Event creation/editing and persistence; invalid end-before-start shows a recoverable
  inline error and keeps the dialog open.
- Meeting notes, persisted decisions, action tasks and their directory tabs.
- Document creation/editing, persisted URL and external-link target.
- Task review/approval and queue removal after reload.
- Calendar Month/Week/Agenda and day navigation; November uses 35 cells rather
  than an unnecessary sixth week. Task deadlines are labeled as due dates, not
  invented midnight appointments.
- Native UI archival of the temporary verification project, event, meeting and
  document. Their associated tasks/decisions disappear from active scoped lists.

## Screenshots

These are actual local browser captures. Populated captures use explicitly named
synthetic verification records created through the UI in the marked demo database;
those records were archived after verification. They are not seeded product/demo
arrays. Empty-state captures were also saved before creating the fixtures.
Only the Next.js development-tools overlay was hidden for clean screenshots.

| View | Desktop light | Desktop dark | Mobile light | Mobile dark |
| --- | --- | --- | --- | --- |
| My Work | [Light](modules-work-light-desktop.png) | [Dark](modules-work-dark-desktop.png) | [Light](modules-work-light-mobile.png) | [Dark](modules-work-dark-mobile.png) |
| Teams | [Light](modules-teams-light-desktop.png) | [Dark](modules-teams-dark-desktop.png) | [Light](modules-teams-light-mobile.png) | [Dark](modules-teams-dark-mobile.png) |
| Projects | [Light](modules-projects-light-desktop.png) | [Dark](modules-projects-dark-desktop.png) | [Light](modules-projects-light-mobile.png) | [Dark](modules-projects-dark-mobile.png) |
| Calendar | [Light](modules-calendar-light-desktop.png) | [Dark](modules-calendar-dark-desktop.png) | [Light](modules-calendar-light-mobile.png) | [Dark](modules-calendar-dark-mobile.png) |
| Meetings | [Light](modules-meetings-light-desktop.png) | [Dark](modules-meetings-dark-desktop.png) | [Light](modules-meetings-light-mobile.png) | [Dark](modules-meetings-dark-mobile.png) |
| Documents | [Light](modules-documents-light-desktop.png) | [Dark](modules-documents-dark-desktop.png) | [Light](modules-documents-light-mobile.png) | [Dark](modules-documents-dark-mobile.png) |

Detail captures use `modules-{project-detail,meeting-detail,event-detail,document-detail}-{light,dark}-{desktop,mobile}.png`.
The [mobile navigation capture](modules-navigation-dark-mobile.png) verifies the new sidebar.
Empty-state captures use `modules-{work,projects,calendar,meetings,documents}-empty-light.png`.

## Remaining reference differences

No claim of full visual parity. Reference names/counts are not copied into the app.
Teams show actual Added dates because there is no historical team-update field.
Projects have one owning team under the existing schema and show explicit leads;
they do not fabricate multiple team tags or an independent owner field. Calendar
uses UTC and a scrollable month grid on narrow screens, with Agenda as the compact
list alternative. Documents are linked resources, not hosted file uploads.

Overview retains its approved existing-record composition. A later pass can
integrate the newly available project/task/event summaries without redesigning its
foundation. Formal access approvals, notifications, document uploads and expanded
record history remain separate features rather than unsupported controls.
