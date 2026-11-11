# BUM UI redesign: Phase 2

Historical record of the earlier UI pass. The final purple / IBM Plex design and
its verification are documented in [final-ui-redesign.md](final-ui-redesign.md).

This pass redesigns existing interfaces only. It preserves the Stage 2 database
queries, mutation endpoint, authentication/authorization policy, disposable
infrastructure, and CRM archival semantics. No modules, dependencies, migrations,
deployment, commits, or pushes were added.

## Audit findings

| Before | Decision |
| --- | --- |
| Each workspace repeated its own header; settings used a third navigation pattern | One authenticated sidebar and breadcrumb shell |
| Page headings used landing-page scale and pushed records down the page | Compact 24–26px page headings, consistent description/action alignment |
| Green/clay colors differed from the documented BoilerBlockchain identity | Neutral light/dark surfaces with restrained Purdue gold |
| Team Access repeated a member card, UUID and four separate labeled forms | One member-by-team matrix; labeled member cards on mobile; UUIDs stay out of the visual hierarchy |
| Every assignment had an always-actionable Save button, including unchanged roles | Save is enabled only for a changed selection; pending/success/error feedback stays beside the assignment |
| Selecting No access immediately deleted the association on submission | Revoke confirmation names the member/team; Cancel is initially focused; no request on cancellation |
| Report statistics were one sentence and its table had no reusable styling | Separate assignment/person/lead counts, filter bar, readable table and mobile rows |
| Error/loading treatment existed only for the report | Shared error recovery, route skeletons, pending controls, and a last-resort layout error view |
| Focus styling omitted several control types | Shared visible focus rings, skip link, named controls, keyboard-scrollable table regions and Radix focus management |

Existing strengths retained: server-side reads, real database options, URL query
filters, native accessible select controls, Radix dialogs, Geist fonts, scoped
permissions, and straightforward club terminology.

## Design system

The direction is a restrained operations application, inspired by the clarity of
Linear rather than a copy of its visual identity. The design skill's marketing
patterns are not applied to tables or administrative workflows. Internal design
settings: low variance (3/10), minimal motion (2/10), daily-work density (6/10).

- Typography: existing Geist and Geist Mono. Body 14px, controls/table text
  12–13px, compact metadata 11px, page headings 24–26px. Mono is limited to
  counts/dates rather than all navigation.
- Spacing: 4px base rhythm; 16–36px page padding; 36px normal controls and
  38–40px mobile controls. Desktop navigation is 232px wide.
- Surfaces: background, sidebar/subtle surface, raised data surface, hover.
  Borders organize information; shadows are limited to modal elevation.
- Accent: Purdue gold for selected navigation, focus, lead badges and primary
  actions. Destructive actions use a semantic red and explicit text.
- Shape: 4px badges, 5–7px controls, 9px data panels, 12px dialogs.
- Components: shared page headers, tabs, metrics, avatars, badges, empty states,
  scroll regions, errors, filter forms, confirmation and pending buttons.
- Color modes: system preference by default, explicit light/dark toggle, stored
  preference applied before hydration to avoid a theme flash. Storage being
  disabled does not prevent the toggle from working for the visit.
- Motion: short control feedback only. Reduced-motion preferences disable it.
- Layers: header 10; navigation overlay/drawer 30/31; dialog overlay/content
  40/41; skip link 50. No animation or large UI dependency was introduced.

Calculated contrast ratios for representative token pairs:

| Pair | Light | Dark |
| --- | --- | --- |
| Main text/background | 15.02:1 | 15.61:1 |
| Muted text/raised surface | 6.00:1 | 6.87:1 |
| Gold badge text/background | 4.90:1 | 7.36:1 |
| Primary button text/background | 5.67:1 | 8.97:1 |
| Input border/raised surface | 3.34:1 | 3.63:1 |

These are token calculations, not a claim of complete WCAG certification.

## Shell and information architecture

Only functional, authorized routes appear: Home, CRM, Pipeline, Team access,
Membership report, Settings. Administration is administrator-only; CRM links
follow the existing CRM read policy. These are navigation hints, not new grants:
every page/service still performs its existing server checks.

The sidebar shows the current member's actual team memberships without implying
that one team replaces another. Education means internal instructors/TAs. Team
labels without an implemented workspace are informational and have no dead links.
Board/leadership navigation can expand as actual authorized modules arrive;
projects, tasks, documents, meetings, decisions and approvals were not built or
advertised as working features.

Below 900px the sidebar becomes a focus-managed Radix drawer. Escape closes it
and returns focus to its trigger. A skip link targets the page content. Team
Access and Membership Report also share local tabs and reciprocal action links.

## Team Access behavior

The existing `listTeamAccess()` and POST route are retained. A client component
renders their real rows, offers name search over the loaded active members, and
submits the same `memberId`, `teamId`, and `role` fields. This local name search
is separate from the SQL-backed membership report.

Selecting a value is a draft until the adjacent save checkmark is clicked. Its
accessible name includes the member and team. Requests disable controls while
pending. Success, server failure and lost access are handled locally; saving
refreshes server data without navigating away from the table.

Revocation uses a named confirmation dialog. Cancel is the initial focus, Escape
returns focus to Save, and cancelling sends no mutation. Confirmation still
submits through the form's normal submit event, preserving the wallet mismatch
guard. There is no change to transaction or authorization behavior.

On mobile each member is a labeled card with one row per team. On tablet the
matrix scrolls inside a named keyboard-focusable region with a sticky member
column and a scroll hint; the entire page does not overflow.

## Membership Report behavior

The existing `getTeamMembershipReport()` remains unchanged. Both filters still
become SQL predicates, all team options still come from PostgreSQL, and matching
counts are SQL aggregates over the same repeatable-read snapshot.

GET form semantics and URL parameters remain. With JavaScript, Next navigation
updates the report without reloading the whole app; an Applying state indicates
that the previous results are being refreshed. Reset remounts controls with the
server's cleared values. Without JavaScript the form remains a normal GET form.

The interface distinguishes assignments, distinct people and lead assignments.
Dates explicitly use UTC. Empty states offer recovery; invalid filters do not
silently broaden the report. Error views contain generic text and a fresh-request
retry rather than database details. Development overlays can still expose normal
local debugging output.

## CRM alignment

All CRM pages use the shared shell, tokens, controls and surface hierarchy. The
existing organization/contact/opportunity forms, lists, pipeline queries and
activity remain. Server-action submit controls show pending state. Archive
controls now confirm the action but call the same archive Server Actions.
Archiving still updates timestamps and retains history; physical CRM deletion
was not added.

## Files changed in this Phase 2 pass

The pre-existing uncommitted Phase 1 implementation remains in the working tree.
The files below are the UI pass, not a claim that every current Git modification
originated during Phase 2.

Shared foundations:

- `app/globals.css`
- `app/layout.tsx`
- `app/global-error.tsx`
- `app/components/app-shell.tsx`
- `app/components/ui.tsx`
- `app/components/filter-form.tsx`
- `app/components/error-state.tsx`
- `app/components/pending-submit.tsx`
- `app/components/confirm-submit.tsx`

Administration:

- `app/admin/teams/page.tsx`
- `app/admin/teams/team-access-table.tsx`
- `app/admin/teams/membership-control.tsx`
- `app/admin/teams/loading.tsx`
- `app/admin/teams/error.tsx`
- `app/admin/teams/report/page.tsx`
- `app/admin/teams/report/loading.tsx`
- `app/admin/teams/report/error.tsx`

Existing workspace alignment:

- `app/page.tsx`
- `app/settings/page.tsx`
- `app/crm/page.tsx`
- `app/crm/pipeline/page.tsx`
- `app/crm/[organizationId]/page.tsx`
- `app/crm/opportunities/[opportunityId]/page.tsx`
- `app/crm/loading.tsx`
- `app/crm/error.tsx`

Tests/documentation:

- `tests/team-report.test.ts`: presentation expectations and Next router mock;
  existing database assertions retained.
- `tests/ui-navigation.test.ts`: three navigation capability checks.
- `docs/cs348-stage2.md`: updated demo control instructions; original Phase 1
  verification record retained as historical evidence.
- `docs/ui-redesign.md`: this audit and design/verification record.

## Executed verification

- `pnpm stage2:test`: **78 tests passed across 19 files**, including all 75
  Stage 2 tests and three new navigation checks.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm stage2:build`: passed. The existing wallet dependency emits a dynamic
  import warning (`ox` through `viem`); it does not fail the build.
- `git diff --check`: passed.
- Browser checks used the marked native PostgreSQL disposable demo database.
  Test execution used the separate marked test database. No club data was used.

Browser verification:

- Granted Demo Casey Research/member, refreshed, and read the persisted value.
- Promoted Casey to lead and saw one matching Research/Lead report row.
- Cancelled revocation: **zero mutation requests**; Cancel initially focused;
  Escape returned focus to Save.
- Confirmed revocation: **one mutation request**; refreshed value was No access;
  separate SQL query found zero Casey rows and two original demo assignments.
- Repeated grant/revoke on mobile for Education; controls disabled while pending;
  refreshed member role persisted before revocation.
- Injected a synthetic HTTP 500 into a save: inline error, `aria-invalid=true`,
  controls enabled for retry, no hidden success or data mutation.
- Applied team/role filters through Next navigation: pending state appeared,
  URL/selection persisted, counts updated; reset cleared both controls.
- Checked member-search empty state and clear recovery, report empty/invalid
  states, skip link and focus outline, drawer navigation and focus return.
- Temporarily removed access to the demo membership join-date column: actual
  report database-error screen rendered. Restored permissions immediately;
  Try again loaded the normal two-assignment report.
- Clearing cookies and navigating to the report redirected to login.
- Created a synthetic CRM organization/opportunity via existing UI, inspected
  desktop/mobile detail, cancelled then confirmed archive. Separate SQL reads
  confirmed both rows remained with archive timestamps. They are retained in
  the disposable demo history only.

Responsive/visual inspection:

- Team Access and Membership Report screenshots at **1440, 834, 390 and 320px**.
  Document scroll width equalled viewport width at all eight route/size pairs.
- Inspected desktop/tablet/mobile screenshots, both light and dark report views,
  mobile navigation/confirmation/error states, CRM detail at desktop/mobile,
  and aligned Home/Settings/CRM/Pipeline screens.
- Corrected light gold-text and input-border contrast during inspection.
- Skeleton templates are implemented at route boundaries; delayed filter/save
  pending states were observed. A production-speed/performance or screen-reader
  certification is not claimed. No Lighthouse/axe dependencies were installed.

## Local screenshots

Screenshots are synthetic and kept in the ignored `.playwright-mcp/` directory:

- `phase2-before-teams.png`, `phase2-before-report.png`
- `phase2-final-admin-teams-desktop.png`
- `phase2-final-admin-teams-report-desktop.png`
- `phase2-teams-834-dark.png`, `phase2-teams-390-dark.png`
- `phase2-final-report-light-desktop.png`, `phase2-final-report-light-mobile.png`
- `phase2-final-report-dark-mobile.png`
- `phase2-mobile-navigation.png`, `phase2-revoke-mobile.png`
- `phase2-save-error-mobile.png`, `phase2-invalid-filters-mobile.png`
- `phase2-database-error-mobile.png`
- `phase2-crm-opportunity-desktop.png`, `phase2-crm-opportunity-mobile.png`
- `phase2-final-home-desktop.png`, `phase2-final-settings-desktop.png`
- `phase2-final-crm-desktop.png`, `phase2-final-crm-pipeline-desktop.png`

Early development snapshots/logs can include hot reload and screenshot caret
style hydration warnings. Later captures use the unchanged caret setting and
wait for the selected theme. Intentional error tests also produce expected local
console/server errors. No suppression of application errors was added.

## Remaining improvements

- Validate the matrix with board members, leads, and instructors/TAs using a
  realistic roster; very large team counts may favor a per-member editor.
- CRM forms are aligned but still use their existing inline/disclosure flow.
  A future task can evaluate a consistent editor pattern and field-level server
  validation feedback without altering archival or business rules.
- Conduct a full screen-reader/accessibility audit and collect production-like
  performance measurements before a broad club rollout.
- New modules should reuse these foundations only once their real routes and
  authorization policies exist. No placeholder navigation is necessary now.

The university's junction-table interpretation and the student's final review
and recording remain unchanged from Phase 1. See `docs/cs348-stage2.md` for safe
startup and the recording outline. AI assistance in this UI implementation,
verification and documentation should be included in the submission disclosure.
