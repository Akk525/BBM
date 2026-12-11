# UI overhaul: structure around what people do

Date: 2026-12-11. Branch: `feat/ui-overhaul` from `main` at `7aab9d4`. Worktree: `BUM-claude-slice-04`
(claude profile, ports 3004 / 55485). Status: design approved in brainstorming; this spec covers the
whole overhaul and specifies Phase 1 in detail. Later phases get their own plans.

This is a new initiative outside the numbered roadmap, approved by the user. It changes structure,
navigation and page layout. It does not change the visual language, the data model, authorization
or mutations.

## 1. Problem

The workspace is organized around the data model, not around what members are trying to do.
Audit of the Cycle 01 build (Chrome, integration profile, 2026-12-11):

- **Membership report.** Administration has two tab rows (Members / Verticals & Access, then Member
  directory / Membership report). Switching to the report changes the page title, so it reads as a
  different screen, although it is the same member list with counts. The report needs
  "Apply filters"; the directory filters immediately. "Verticals" in the sidebar and "Verticals &
  Access" in Administration overlap.
- **Relationships.** "Relationships" means organizations: "New relationship" creates an
  organization, the breadcrumb reads Relationships › Organization, the button reads "Edit
  relationship". Contacts are reachable only inside an organization. The Pipeline tab's heading is
  "Relationship pipeline". Slice 02 also calls project–CRM links "relationships".
- **General.** Detail pages are stacks of bordered cards (the board meeting page has nine). Icons
  repeat for different destinations (Verticals and Administration share one). Mutating actions
  (Publish, Remove *name*) sit inline with the same weight as harmless ones. There is no global
  search or command menu.

## 2. Principles

1. **Keep the current look.** IBM Plex Sans and Mono, the existing semantic tokens in
   `app/globals.css` (light and dark), radii, density and elevation stay. No new fonts, colors,
   gradients, glows, glass, sparkle icons or decorative illustration. The overhaul changes where
   things are and how they are composed, not how they are painted.
2. **Every element answers "what do I do next?"** No vanity statistics. A number appears only if it
   links to the list it counts. Home shows only things that need action or are imminent.
3. **One click to the common jobs** from wherever the user is: assign a task, log a follow-up,
   record a decision, check someone's verticals. Through peeks, editable properties and ⌘K.
4. **Keyboard everywhere.** ⌘K, `/` to focus a table's search, ↑/↓ and Enter in tables, Esc to close
   a peek; focus returns to the row that opened it.
5. **Honest states.** Empty, loading, error and restricted states say what is happening and what to
   do. Navigation never leads to a forbidden page.
6. **Agent-ready without AI theatre.** Every record keeps a stable URL and ID. The activity timeline
   renders a general actor so that MCP mutations (roadmap 11) can later appear as, for example,
   "Claude (via MCP) on behalf of Blake". No agent features or schema changes now.

## 3. Who uses it

Capabilities combine; they are not a ladder. One person can contribute to one project, lead
another, belong to Operations and sit on the board.

| Person | Typical capabilities |
| --- | --- |
| Applicant (wallet linked, not approved) | Access-request screen only |
| New member | Member read access, no project or vertical yet |
| Contributor | Project membership(s) |
| Project lead | Project Lead role(s) |
| Vertical lead | Vertical Lead role |
| Operations / partnerships | Operations membership: CRM read; Operations lead: CRM write, board meeting management |
| Board / leadership | Board meeting access |
| Administrator | `org_permission = administrator` |
| Alumni / inactive (later, roadmap 12) | Archived; history only |

New members see everything that is open to members from day one (decision B); Home guides them.

## 4. Navigation

```
Search or jump to…                ⌘K
Home
My Work                           (open count from Phase 5)
Records
  People
  Organizations                   CRM access
  Deals                           CRM access
  Projects
  Meetings
My projects                       only projects the user belongs to
My verticals                      only verticals the user belongs to
  All verticals
Workspace
  Calendar
  Documents
Admin                             administrators only
Settings
Account menu                      name, permission, theme selector, sign out
```

- The sidebar is built from server-resolved capabilities. `ShellIdentity` gains project
  memberships (id, name, role) and board access, resolved through the shared policies. The sidebar
  is a convenience, not a boundary: every page still authorizes on the server.
- Each destination has a distinct icon.
- The top bar holds the breadcrumb and page actions only. The theme selector moves into the account
  menu. The collapsible icon rail and mobile drawer are kept.

### Route map

The app is not in production. Routes move and **old routes are deleted**, with no redirects. Each
phase moves its own routes and updates every link, `revalidatePath` call and test that refers to
them (about 14 files reference `/crm`, 11 `/members`, 15 `/admin/teams`, 8 `/teams`).

| Old | New | Phase |
| --- | --- | --- |
| `/members` | `/people` | 1 |
| `/members/[memberId]` | `/people/[memberId]` | 1 |
| `/members/positions`, `/members/positions/[positionId]` | `/people/positions`, `/people/positions/[positionId]` | 1 |
| `/admin/teams` | `/admin/access` | 1 |
| `/admin/teams/report` | removed; becomes the People "Report" view | 1 |
| `/admin/positions`, `/admin/access-review` | unchanged | — |
| `/crm` | `/organizations` | 2 |
| `/crm/[organizationId]` | `/organizations/[organizationId]` | 2 |
| `/crm/pipeline` | `/deals` | 2 |
| `/crm/opportunities/[opportunityId]` | `/deals/[opportunityId]` | 2 |
| `/teams`, `/teams/[teamId]` | `/verticals`, `/verticals/[teamId]` | 3 |
| `/meetings…`, `/projects…`, `/work`, `/calendar…`, `/documents…`, `/settings` | unchanged | — |

Product vocabulary follows the routes: Organizations, Contacts, Deals (opportunity records),
People, Verticals, Meetings. "Relationship" is reserved for typed project–CRM links (Slice 02).
Database tables and service names are not renamed.

## 5. Page patterns

### Record page (layout A)

Header (icon or avatar, title, status badges, primary and quiet actions) → tabs with counts →
main column + properties rail on the right. Sections are separated by whitespace and hairlines,
not bordered boxes. The Overview tab shows what matters now; heavy sections get their own tab.

| Record | Tabs |
| --- | --- |
| Person | Overview · Positions · History · Lifecycle (only when the viewer may see it). Activity waits for a permission-scoped person activity read. |
| Organization | Overview · Contacts · Deals · Projects · Activity |
| Deal | Overview · Activity |
| Project | Overview · Tasks · Milestones & updates · Relationships · Activity |
| Vertical | Overview · People · Projects · Board · Activity |
| Meeting | Overview · Decisions · Action items · Attendance · Activity |

Confidentiality notices stay visible on restricted records (for example the board meeting notice)
and render as one quiet line under the header, not as a banner card.

### Table page

Page header → view tabs → search and filters → table → count line. Filters apply immediately and
persist in the URL. Clicking a row opens a **peek** (right-side panel with the record's key
properties, the primary actions and "Open full page"); the peek is addressable by URL so it can be
shared. Views are a fixed, code-defined set per table; user-defined saved views are roadmap 7.

People views: **Members · By vertical · Leads · Everyone · Report**. Everyone keeps Slice 05's former-member directory; Report is administrators only. Report shows the assignment, distinct-member
and lead counts for the current filters above the table. It replaces `/admin/teams/report` and
uses the same SQL-backed report function.

### Home (adapts to the person)

Sections render only when they have content, in this order:

| Section | Shown when | Content |
| --- | --- | --- |
| Get started | No project and no vertical | Wallet linked, find your vertical, join a project; verticals with leads and project counts |
| Needs attention | Any overdue or due-today item | Overdue and due-today tasks assigned to the user or in projects the user leads; CRM follow-ups due for CRM users |
| My projects | Project membership | Per project: next milestone and progress |
| Since the last board meeting | Board access | Open board action items and recent decisions |
| Access requests | Administrator and pending requests | Count linking to the review |
| Coming up | Any | Next 7 days of events, meetings and deadlines the user can see |

The header is a greeting plus a one-line summary ("2 things need you today"). The count row
(open tasks, overdue, follow-ups this week) appears only when the user has work, and each count
links to its filtered list.

### Actions

Three tiers: primary (one per view), quiet, and destructive. Destructive actions always confirm
(existing `ConfirmSubmit`) and never sit inline beside quiet actions; they live in the record's
"…" menu or the properties rail's record-management section. Actions the user cannot perform are
not rendered.

## 6. Components

All in the current visual language, in `app/components/`, extending what exists rather than
replacing it.

| Component | Responsibility | Built from |
| --- | --- | --- |
| `AppShell`, `Sidebar`, `AccountMenu` | Capability-built navigation, pinned projects and verticals, theme in account menu, rail and drawer | `app-shell.tsx`, `theme-selector.tsx` |
| `CommandMenu` | ⌘K: jump to any sidebar destination; search names of People, Projects, Organizations, Deals and Meetings the user can read | new, Radix dialog; server route over scoped services |
| `RecordPage`, `RecordTabs` | Record layout A | `workspace-record.tsx` (`WorkspaceRecord`, `RecordSection`), `SectionTabs` |
| `PropertiesPanel` | Label–value rows, inline edit when permitted | new |
| `ActivityTimeline` (Phase 2) | Actor, verb, target, time from workspace activity; actor is a general descriptor. Lands with CRM, where scoped activity reads exist. | existing activity reads |
| `DataTable`, `ViewTabs` | Sort, `/` search, row keyboard navigation, immediate URL filters, count line, views | `workspace-directory.tsx`, `DirectorySearch`, `DirectorySort`, `SectionTabs` |
| `PeekPanel` | Row peek, URL-addressable, Esc closes, focus returns | Radix dialog |
| Action tiers | Primary, quiet, destructive with confirmation; rare or destructive row actions sit in a `MoreActions` disclosure | `PendingSubmit`, `ConfirmSubmit` |
| `AccountMenu` | Settings link and theme, via `@radix-ui/react-dropdown-menu` (the one new dependency) | `theme-selector.tsx` |

Units stay small and single-purpose: the shell does not know about records, `DataTable` does not
know about peeks (it emits row activation), and pages compose them.

## 7. Data, authorization and safety

- **UI only.** No schema, migration, authorization-policy or mutation changes. Services in
  `lib/workspace/`, `lib/tasks/`, `lib/crm/`, `lib/progression/` and `lib/authz/` keep their
  behaviour. Server actions keep their logic; only `revalidatePath` targets and links change.
- **New reads** (shell identity, ⌘K search, Home feed) are thin functions over existing scoped
  services and policies. They filter inaccessible rows, counts and options before returning.
  Board-restricted meeting content, decisions and unpublished action items must not appear through
  ⌘K, Home, counts or the sidebar for users without board access.
- `ShellIdentity` stays server-built; the client never derives capabilities.
- Audit behaviour is unchanged; the overhaul adds no mutations.

## 8. Verification (every phase)

- `pnpm typecheck`, `pnpm lint`, `pnpm worktree test` (full suite), `pnpm worktree build`.
- New tests for new reads: shell capabilities per role; ⌘K and Home exclude restricted meetings,
  decisions, unpublished tasks, inaccessible projects and CRM records for non-CRM users; counts
  match the visible rows; removed routes return 404.
- Chrome on the claude profile (port 3004): each converted screen in light and dark, desktop and
  mobile, as at least a new member, a project lead with Operations, and an administrator.
  Screenshots in `docs/design-review/`.
- Keyboard pass: ⌘K, table navigation, peek open and close with focus return, skip link.
- Report actual results and gaps in a phase record under `docs/`.

## 9. Phases

| Phase | Scope |
| --- | --- |
| **1. Foundation + People** (this spec) | Shell, sidebar, account menu, ⌘K, `RecordPage`, `PropertiesPanel`, `ActivityTimeline`, `DataTable`, `ViewTabs`, `PeekPanel`, action tiers. People table with views and peek, person record page, Report view, `/members` → `/people`, Admin trimmed to `/admin/access`, positions and access review. |
| 2. Organizations, Contacts, Deals | Rename and route moves, organization and deal record pages, pipeline view |
| 3. Projects and Verticals | Record pages, `/teams` → `/verticals`, vertical board inside the vertical record |
| 4. Meetings | Record layout A for meetings, decisions as a tab and as a list view |
| 5. Home and My Work | Adaptive Home, My Work as a `DataTable` with views |
| 6. Remaining | Calendar, Documents, Settings, login |

## 10. Out of scope

New visual language or fonts; schema or authorization changes; user-defined saved views,
full-text search, import/export (roadmap 7); insights or intelligence surfaces (roadmap 9);
MCP and agent features (roadmaps 10–11); alumni profiles (roadmap 12).

## 11. Environment notes

- The claude profile's demo database still holds the provisional, rejected `0013`. The user
  approved rebuilding it from the `0012` state with synthetic data before Phase 1 screenshots.
- Brainstorming mockups live in `.superpowers/`, which is git-ignored.
- Keep `develop` and the coursework checkout at `14cd018` until the CS348 Stage 3 recording is done; its guide links `/admin/teams` and `/admin/teams/report` on that commit.
- In Phase 1 the sidebar labels CRM destinations Organizations and Deals while they still link to `/crm` and `/crm/pipeline`; Phase 2 moves the routes.
