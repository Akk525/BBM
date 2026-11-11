# Shell and Overview visual review

Scope: the application shell and Overview only. Stop here for approval before
refining Relationships, record detail, or Administration. No deployment or push.

## Reference audit and design gaps

Reviewed both supplied composite references: all six panels in Image 1 and all
nine in Image 2, including the relationship inspection view. Both establish a
compact sidebar, slim breadcrumb toolbar, left-aligned page titles, fine borders,
small summary cards, restrained purple, and dense operational lists. Image 2 also
establishes the Management grouping and bottom Settings placement.

Inspected the actual running baseline, not just source. Its screenshot is
[overview-before-light.png](overview-before-light.png). It had a 228px sidebar,
56px toolbar, 36px desktop content padding, 116px metric cards, large list icons,
a separate scope/refreshed row, and an unrelated New relationship button. Upcoming
follow-ups were mixed with overdue items; attention rows omitted the reason for
attention. Recent information only showed relationship creation.

The implemented routes support Relationships, Pipeline, Administration, membership
reports, Settings, and canonical organization/opportunity pages. My Work, team and
project directories, Calendar, Knowledge modules and global search have no working
UI routes/services. Their sample data and controls are not reproduced.

## Changes in this pass

| Source | Result |
| --- | --- |
| `app/components/app-shell.tsx` | Desktop collapse/expand control, accessible icon navigation, top-bar account link; existing permission-aware destinations, breadcrumbs, bottom account/Settings and mobile drawer preserved |
| `app/globals.css` | 216px sidebar and 60px collapsed rail; 48px toolbar; 24px desktop content insets; compact navigation/type; lighter neutral surfaces, 5/6px radii, explicit theme-selector icon/text padding; Overview metrics/lists/rows and responsive styling |
| `app/page.tsx` (`/`) | Removed creation action and scope row; small metrics; overdue-only attention with reason, owner, organization and short date; recent relationship additions and personal team joins ordered by real timestamps; separate upcoming follow-ups; linked summary records |
| `tests/workspace-ui.test.ts` | Updated the existing Overview regression to require no creation action and verify attention/upcoming separation, reason, owner and truthful update labels |

Shared shell tokens, heading styles and content insets affect existing routes;
their page implementations and domain behavior were not changed in this pass.
IBM Plex Sans/Mono, the theme bootstrap, storage and System behavior are retained.

## Preserved functionality

All metrics remain derived from existing authorized database reads. Ordinary
members receive only their own team summaries. CRM reads retain service-level
authorization, and administrator counts retain administrator guards. No database
schema, migration, seed, mutation, API, authentication, authorization, CRM archival,
membership CRUD or membership-report code was changed. Existing uncommitted work
was retained. Visual captures use the already provisioned marked synthetic local
demo database; tests use its separate marked disposable test database.

## Verification

- `pnpm stage2:test`: 94 tests passed across 21 files, including CRM, permission,
  authentication, membership CRUD and SQL membership report regressions.
- `pnpm typecheck`, `pnpm lint`, `git diff --check`: passed.
- `pnpm stage2:build`: passed. Existing ox/viem dynamic-import warning remains.
- Browser checks: desktop collapse to 60px and expansion; mobile focus trap,
  Escape and focus return; filtered overdue metric navigation; upcoming record
  click-through to its canonical opportunity route and return navigation.
- Dark preference persisted through reload. System responded live to both light
  and dark browser media settings. Both themes use the same markup/layout.
- No horizontal document overflow at 320, 390, 768, 1024 or 1440px.
- Screenshots wait for loaded fonts/theme. Only the Next.js development-tools
  overlay is hidden for clean captures; application content is not hidden.

An initial theme value read was taken before hydration completed; rechecking after
the selector synchronized confirmed the stored Dark preference. Two browser
navigation checks used incorrect expected labels (Pipeline instead of Relationship
pipeline; Workspace on an opportunity breadcrumb); checks were corrected and
navigation passed. These were automation selector errors, not app errors.

## Actual browser screenshots

| View | Light | Dark |
| --- | --- | --- |
| Overview, 1440px | [Desktop light](overview-light-desktop.png) | [Desktop dark](overview-dark-desktop.png) |
| Overview, 390px | [Mobile light](overview-light-mobile.png) | [Mobile dark](overview-dark-mobile.png) |

Also captured [collapsed sidebar](sidebar-collapsed-dark.png) and
[mobile navigation](navigation-dark-mobile.png). Captures were visually inspected
against the reference hierarchy, density, alignment, borders, type and color.

## Remaining differences and next slice

This is closer to the reference composition, not full visual parity. Available
data still makes Overview relationship-heavy. Recent updates currently mean real
relationship additions and personal team joins, not a complete activity feed.
No project/task/event/decision metrics are fabricated. The shorter navigation
reflects implemented capabilities; unsupported search/notification controls are
omitted. Attention rows use an extra metadata line to keep owner and overdue
reason legible. Light is reference-driven; Dark uses the existing semantic tokens
because no approved dark reference was supplied.

Relationship-directory, record-detail and Administration visual refinements and
their dedicated eight-screen capture matrix are deferred until this checkpoint
is approved. The recommended next slice is the Relationships directory: compact
toolbar/table density and consistent row inspection while retaining current
search, filters, sorting, creation and server authorization.
