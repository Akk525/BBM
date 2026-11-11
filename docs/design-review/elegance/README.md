# BoilerBlockchain workspace — design review

Implemented November 11, 2026. All nine primary interfaces share the revised
visual system. No push or deployment was performed.

## Audit and design rationale

The [initial audit](AUDIT.md) records the before-state of each interface and the
research sources. The core problem was equal visual weight: navigation, content,
metadata, states and properties occupied nearly identical neutral layers.
Small text and generic empty states made the interface feel flat despite its
sound information architecture.

The new composition uses a quiet navigation rail, an inset working canvas,
white/charcoal record surfaces, softer property surfaces and a restrained violet
accent. Type sizes, row rhythm, surface boundaries and identity colors establish
hierarchy. Green, amber, rose and blue indicate meaningful states, accompanied by
text. Short entry and inspection transitions respect reduced-motion preferences.

The [club website](https://www.boilerblockchain.org/) informed the violet and
black/white identity and supplied the official logo. IBM Plex Sans and Mono remain
the workspace typefaces. The [Awwwards Clean gallery](https://www.awwwards.com/websites/clean/)
informed composition and typographic restraint. [Linear's design refresh](https://linear.app/now/behind-the-latest-design-refresh)
informed quiet navigation and perceptual hierarchy; [Attio](https://attio.com/)
remains a reference for connected records and contextual inspection.

## Changes by interface

| Interface / route | Implemented refinement |
| --- | --- |
| Overview `/` | Grouped metric strip; actual scoped project/task/event reads; overdue treatment; independent content-height attention/upcoming and recent-update columns; compact CRM/member context links; canonical record links |
| My Work `/work` | Conditional, data-backed task focus banner; explicit overdue/today labels; semantic status/priority styling; purposeful empty state |
| Teams `/teams` | Clear identity/name/focus hierarchy, stable identity colors and consistent directory controls |
| Projects `/projects` | Readable collection surface, status hierarchy, shared row interaction and contextual record/property presentation |
| Relationships `/crm` | Refined directory rhythm, owner/status identity, inspection drawer and canonical detail surfaces; existing pipeline and tabs retained |
| Calendar `/calendar` | Current-day emphasis, separate event/meeting/task tones, compact segmented controls and upcoming list |
| Meetings `/meetings` | Consistent title, outcomes, decisions/actions and record-section hierarchy |
| Documents `/documents` | Readable type/identity metadata and document-specific empty guidance |
| Administration `/admin/teams` | Role/status hierarchy, access drawer composition and aligned membership-report surfaces |

The shell uses the official club mark, consistent 240px sidebar, compact header,
native Light/Dark/System selector, responsive navigation, clear focus treatment and
readable directory filters. Phone search fields take a full row instead of being
squeezed by filters. Month/week calendars retain their focusable horizontal scroll
region; Agenda provides a narrow-screen list.

## Components and files

- `app/workspace-design.css`: shared design layer for all nine routes, canonical
  records, properties, dialogs, drawers, calendar, reports and responsive states.
- `app/globals.css`: semantic theme tokens.
- `app/layout.tsx`: shared design import and brand icon metadata.
- `app/components/app-shell.tsx`: official logo and route-level presentation hook.
- `app/components/ui.tsx`: semantic badges, stable identity colors, subject-aware
  empty states and due-date presentation.
- `app/components/workspace-directory.tsx`: contextual empty guidance.
- `app/page.tsx`: operational Overview composition using existing authorized reads.
- `app/work/page.tsx`: task focus summary and due dates.
- `app/calendar/page.tsx`: record-kind styling hooks and scroll-region guidance.
- `app/admin/teams/team-access-table.tsx`: semantic role/status presentation.
- `public/boiler-blockchain.webp`: official club mark.
- `tests/workspace-ui.test.ts`: Overview permission/count regression.

The existing worktree contains earlier implementation work too. The list above
describes this design pass, not every pre-existing uncommitted change.

## Preserved behavior

Authentication, live permission checks, canonical routes, search/filter/sort,
record CRUD, task approvals, explicit project membership, CRM ownership/history,
membership CRUD and SQL reports remain in place. No service mutation, schema,
migration or authorization rule was changed in this pass. Overview now composes
additional existing scoped read services; it does not fabricate operational data.

## Verification

- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm stage2:test`: **107 tests passed across 22 files** against the isolated
  marked local test database. Includes membership CRUD/report persistence,
  workspace authorization and the new Overview regression proving team membership
  does not expose a restricted project or its tasks.
- `pnpm stage2:build`: passed. Existing nonfatal ox/viem dynamic dependency warning
  remains in the wallet verification dependency chain.
- Browser captures: all nine primary interfaces at 1440px and 390px, Light and Dark.
- Additional width checks: all nine at 320px, 768px and 1024px; no document-level
  horizontal overflow. Calendars deliberately scroll within their own region.
- Browser interaction checks: relationship search and descending sort, Enter to
  canonical relationship detail, inspection Escape/focus restoration, create-dialog
  and access-drawer open/close, sidebar collapse and nine-link phone navigation.
- Theme checks: explicit Light/Dark switching; System follows live OS media changes
  and persists across reload. Theme resolution remains in the pre-hydration script
  and CSS media query, with no independent dark layout.
- Eight main text/token pairs were checked per theme; the lowest measured ratio
  was 4.96:1 in Light and 5.95:1 in Dark. This is not a full accessibility audit.

Populated-state screenshots use clearly named synthetic records created through
the existing UI in the isolated local demo database. The temporary project/task,
event, meeting and document have subsequently been archived through their normal
forms. No production data was accessed or substituted. `overview-current-*` and
`*-empty-*` show the resulting current state.

## Screenshot index

| View | Light desktop | Dark desktop | Light phone | Dark phone |
| --- | --- | --- | --- | --- |
| Overview, populated verification | [Light](overview-light-desktop.png) | [Dark](overview-dark-desktop.png) | [Light](overview-light-mobile.png) | [Dark](overview-dark-mobile.png) |
| My Work | [Light](work-light-desktop.png) | [Dark](work-dark-desktop.png) | [Light](work-light-mobile.png) | [Dark](work-dark-mobile.png) |
| Teams | [Light](teams-light-desktop.png) | [Dark](teams-dark-desktop.png) | [Light](teams-light-mobile.png) | [Dark](teams-dark-mobile.png) |
| Projects | [Light](projects-light-desktop.png) | [Dark](projects-dark-desktop.png) | [Light](projects-light-mobile.png) | [Dark](projects-dark-mobile.png) |
| Relationships | [Light](relationships-light-desktop.png) | [Dark](relationships-dark-desktop.png) | [Light](relationships-light-mobile.png) | [Dark](relationships-dark-mobile.png) |
| Calendar | [Light](calendar-light-desktop.png) | [Dark](calendar-dark-desktop.png) | [Light](calendar-light-mobile.png) | [Dark](calendar-dark-mobile.png) |
| Meetings | [Light](meetings-light-desktop.png) | [Dark](meetings-dark-desktop.png) | [Light](meetings-light-mobile.png) | [Dark](meetings-dark-mobile.png) |
| Documents | [Light](documents-light-desktop.png) | [Dark](documents-dark-desktop.png) | [Light](documents-light-mobile.png) | [Dark](documents-dark-mobile.png) |
| Administration | [Light](administration-light-desktop.png) | [Dark](administration-dark-desktop.png) | [Light](administration-light-mobile.png) | [Dark](administration-dark-mobile.png) |

Additional evidence:

- Current Overview: [Light](overview-current-light.png), [Dark](overview-current-dark.png).
- Empty My Work: [Light](work-empty-light.png), [Dark](work-empty-dark.png).
- Empty Projects: [Light](projects-empty-light.png), [Dark](projects-empty-dark.png).
- Empty Documents: [Light](documents-empty-light.png), [Dark](documents-empty-dark.png).
- Relationship detail: [Light](relationship-detail-light.png), [Dark](relationship-detail-dark.png).
- Project detail: [Light](project-detail-light.png), [Dark](project-detail-dark.png).
- Meeting detail: [Light](meeting-detail-light.png), [Dark](meeting-detail-dark.png).
- Document detail: [Light](document-detail-light.png), [Dark](document-detail-dark.png).
- SQL membership report: [Light](membership-report-light.png), [Dark](membership-report-dark.png).
- Access drawer: [Light](member-access-light.png), [Dark](member-access-dark.png).
- Create dialog: [Light](create-project-light.png), [Dark](create-project-dark.png).
- [Relationship inspection](relationship-inspection-light.png).

## Remaining differences and next slice

This is an intentional evolution of the approved mockups: more surface depth,
stronger type hierarchy and selective semantic color. It is not a pixel-parity
claim. The actual database has fewer populated modules than the reference image,
so current empty states remain visible. CRM retains its implemented organization /
opportunity model instead of inventing the mockup's organization type/stage fields.
Documents remain an external-link registry. Global search is not implemented and
has not been represented by a decorative control.

Next, review this visual direction in a normal club workflow with representative
authorized records. Prioritize any readability or density adjustments from that
review, then address focused product improvements such as cross-object search or
calendar mobile presentation as separate functional slices.
