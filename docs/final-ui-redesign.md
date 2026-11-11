# Stage 2 final UI redesign

Verified November 10, 2026. This record describes only the final UI pass on top
of the existing uncommitted Stage 2 implementation. Earlier changes and test
coverage were preserved.

## A. Files changed in this pass

- `app/globals.css`: shared palette, typography scale, neutral controls, navigation
  selection, compact summary counts, table density, mobile rules and workspace lists.
- `app/layout.tsx`: replace Geist with IBM Plex Sans (400/500/600) and IBM Plex Mono
  (400/500), using Next font loading and existing CSS variables.
- `app/components/ui.tsx`: remove unused duplicate administration tabs; rename the
  gold badge tone to accent; retain summary explanations for assistive technology.
- `app/admin/teams/page.tsx`: remove redundant local tabs, preserving the existing
  header action, query, counts, search and membership controls.
- `app/admin/teams/report/page.tsx`: remove redundant local tabs and apply the
  renamed badge tone. Report query calls and filter behavior are unchanged.
- `docs/ui-redesign.md`: identify the previous design record as historical.
- `docs/final-ui-redesign.md`: this final implementation and verification record.

No backend service, API, schema, migration, package manifest, authorization policy,
or database safety code was changed in this pass. No dependencies were added.
No deployment, commit or push was performed.

## B. Design system

The brand reference was https://www.boilerblockchain.org. Linear and Attio inform
restraint and hierarchy; no claim is made to use their proprietary components.
The design-taste-frontend skill was used for the audit and visual restraint only;
its marketing layouts and animation prescriptions do not apply to this admin app.
Design variance 3/10, motion 2/10, operational density 6/10.

Shared semantic tokens now provide near-black background (#111113), charcoal
surfaces (#171719 / #1b1b1e), white and muted-gray text, and purple accents
(#b5a0ed dark / #6950b5 light). The existing light/system/manual theme model is
preserved. Purple is limited to selected navigation, focus, links and occasional
role emphasis. Ordinary actions are neutral; destructive actions retain red.

The existing shared buttons, inputs, native selects, badges, table/scroll regions,
Radix dialogs, page headers, error/empty states and loading skeletons inherit the
same tokens. Page headings are 22–23px; body 14px; data and controls 12–13px.
IBM Plex Mono is used for counts, dates, record metadata and wallet identifiers.
Next font loading serves the fonts from the application. Browser computed styles
and FontFaceSet confirmed both Plex families were loaded.

Data rows use 12px vertical padding. Counts use an inline summary rather than
large statistic panels. Controls use 5px corners and data surfaces 6px. Thin
separators establish structure. The existing 232px sidebar, breadcrumbs,
permission-scoped routes, skip link and mobile drawer remain. No nonfunctional
navigation was added. Home uses a plain list with separators instead of cards.

Representative calculated contrast ratios (light / dark):

| Pair | Light | Dark |
| --- | --- | --- |
| Main text/background | 15.02 | 16.14 |
| Muted text/raised surface | 6.00 | 6.95 |
| Purple badge text/tint | 5.23 | 6.72 |
| Input border/raised surface | 3.34 | 3.12 |

These measurements are not a full accessibility certification.

## C. Before and after

| Screen | Audited starting state | Final result |
| --- | --- | --- |
| Team Access / Teams administration | Geist and gold accents; duplicate sidebar, tabs and report links; large three-column counts; taller rows | Plex typography, subdued purple selection, compact counts, one sidebar navigation hierarchy, contextual report action and tighter matrix |
| Membership Report | Large count strip, duplicate local tabs, gold lead badges | Inline SQL-derived counts, aligned neutral filter controls, compact records, restrained purple lead badge and mono dates |
| Home | Individually bordered workspace cards | Quiet workspace list with thin separators |
| CRM / Pipeline | Prominent metric panels and earlier shared colors/type | Flatter contextual summary links and consistent Plex, neutral actions and shared surfaces |
| Settings | Earlier global typography and colors | Consistent compact type, section dividers, mono wallet address and neutral session controls |

The report still executes the same SQL-backed filtering/counting function and
uses the same database-derived team options. Filters remain URL-persisted.
The matrix retains native role selects, adjacent contextual saves and destructive
confirmation. PostgreSQL upsert and physical membership deletion are unchanged.
CRM retains its archival semantics.

## D. Screenshots

Finished synthetic-data screenshots are in ignored `.playwright-mcp/`:

- `final-team-access-{1440,834,390,320}-{dark,light}.png` (8 files).
- `final-membership-report-{1440,834,390,320}-{dark,light}.png` (8 files).
- `final-{home,settings,crm,crm-pipeline}-{1440,320}-{dark,light}.png` (16 files).
- `final-revoke-320-light.png` (confirmation inspection).

Priority-screen screenshots were recaptured after the last stylesheet cleanup.
Final captures wait for fonts and theme state, preserve the caret setting, and
hide only Next's development-tools portal while capturing. The portal is not
hidden by application code. An earlier screenshot-tool caret injection produced
a hydration warning; final captures avoid that injection.

## E. Responsive and accessibility verification

Actual browser verification used only a new native PostgreSQL cluster under
`/private/tmp/bum-final-ui`, listening on loopback port 55483. The existing safety
initializer and setup created separately marked demo and test databases and
seeded synthetic identities. No real club database or data was accessed.

All six routes (Team Access, Membership Report, Home, Settings, CRM, Pipeline)
were checked at 1440, 834, 390 and 320px, in dark and light themes: 48 route/theme/
width combinations. The document scroll width equalled the viewport in every
combination. Team Access scrolls inside its named table region on tablet, with
its member column sticky and a scroll hint. On mobile, member rows become
labeled groups so all team controls remain available without page overflow.

Observed browser checks:

- Grant Demo Casey Research/member, reload and read persisted member value.
- Change the role to lead; apply Research + Lead filters using the real form;
  URL contains both filters, one Casey row and counts of 1/1/1 appear.
- Reload filtered URL; selected role remains lead.
- Revoke confirmation initially focuses Cancel. Escape returns focus to the
  exact Save control. Cancelling sends zero mutation requests.
- Confirm revocation, reload and observe No access. A separate SQL SELECT
  confirms zero Casey membership rows and the original two assignments remain.
- Repeat member grant/read/revoke successfully using consistent localhost.
- Search has a no-match state and Clear search restores the table.
- Invalid report filters show reset recovery; Research + Lead after deletion
  shows the zero-match state.
- Mobile navigation traps focus in the drawer; Escape returns focus to Open
  navigation. Existing links navigate to their actual pages.
- Keyboard Tab exposes the skip link with a solid 2px focus outline.
- A synthetic intercepted save HTTP 500 displays the inline error, marks the
  role select aria-invalid, and leaves it enabled for retry. No database write
  is performed by this injected failure.

No full screen-reader, axe or Lighthouse audit is claimed. Existing server and
integration tests continue to cover report errors and authorization.

## F. Regression verification

- `pnpm stage2:test`: 78 tests passed across 19 files after final component cleanup.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `git diff --check`: passed.
- `pnpm stage2:build`: passed; existing `ox` / `viem` dynamic-import warning remains.

The app server was stopped before building to avoid sharing `.next` between
Next dev and build. Test truncation used only the separately marked test database.
Setup applied existing migrations only to the fresh disposable databases.

## G. Remaining issues and limits

- Existing Next development redirect behavior normalizes the 127.0.0.1 hostname
  to localhost on the membership POST redirect. The write succeeds but a fetch
  from 127.0.0.1 reports a CORS failure while following the redirect. Browser CRUD
  was completed using `http://localhost:3000` consistently. API/backend behavior
  was preserved in this UI pass. Use localhost for the local demonstration.
- Very large team rosters still require horizontal scrolling at tablet widths;
  this is confined to the accessible table region, not the page.
- Review with a real-world-sized synthetic roster and a full screen-reader audit
  remain appropriate follow-up work. No other blocking visual defects were found
  in the inspected screens.
- The existing Stage 2 rubric interpretation and student review/recording remain
  as documented in `cs348-stage2.md`.

OpenAI Codex assisted with this UI implementation, local synthetic browser/SQL
verification, screenshots and documentation. Include this assistance in the
submission disclosure.
