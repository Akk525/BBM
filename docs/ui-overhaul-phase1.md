# UI overhaul — Phase 1 (Foundation + People)

Branch `feat/ui-overhaul`, based on `main` at `7aab9d4`. Spec: `docs/superpowers/specs/2026-12-11-ui-overhaul-design.md`. Plan: `docs/superpowers/plans/2026-12-11-ui-overhaul-phase1.md`.

The visual language is unchanged: IBM Plex, the existing token values, radii and density. New structural styles live only in `app/workspace-structure.css` and use existing tokens.

## 1. What changed

### Routes (no redirects; the app is not in production)

| Old | New | Status |
|---|---|---|
| `/members` | `/people` | Done, old route returns 404 |
| `/members/[memberId]` | `/people/[memberId]` | Done |
| `/members/positions…` | `/people/positions…` | Done |
| `/admin/teams` | `/admin/access` | Done, old route returns 404 |
| `/admin/teams/report` | People view `/people?view=report` (admin only) | Done, old route returns 404 |
| `/crm`, `/crm/pipeline` | Labelled Organizations and Deals in the sidebar; routes move in Phase 2 | Labels only |

### Shell and shared components

- **Shell identity.** `lib/workspace/shell-identity.ts` resolves the sidebar's capabilities on the server through the shared policies: administrator, CRM, board, verticals and projects.
- **Sidebar.** `app/components/navigation-model.ts` and `app-shell.tsx` build the sidebar per person: Home and My Work; Records; My projects; My verticals; Workspace; and an Admin/Settings footer. Each destination has a distinct icon, and the active link is chosen by longest matching prefix. The brand, search and footer stay pinned while the nav scrolls.
- **Account menu.** `account-menu.tsx` is a Radix dropdown holding account settings and the theme. The top bar now holds only the sidebar toggle and breadcrumbs.
- **Command menu (⌘K).** `command-menu.tsx`, with `lib/workspace/command-search.ts` and `POST /api/search` (origin-checked). It jumps to sidebar destinations and searches People, Projects, Organizations, Deals and Meetings through the existing scoped services. It uses the ARIA 1.2 combobox pattern.
- **Tables and filters:**
  - `DataTable` has keyboard row navigation: ↑/↓ moves, Enter opens the record, Space or a click opens the peek.
  - `PeekPanel` is addressed by `?peek=`.
  - `withParams` is a URL helper.
  - `FilterForm` gains a live mode: debounced, `/` focuses search, and it replaces history entries. Non-live forms keep their Back history.
- **Record layout.** `WorkspaceRecord` gains optional badges, tabs with counts, and a record-management rail section. Other changes:
  - `RecordSection` moved to `record-section.tsx` and is re-exported.
  - A new `MoreActions` disclosure closes on Escape or an outside click.
- **404 page.** `app/not-found.tsx` provides a themed 404 inside the shell. Next's default page broke the shell styling.

### People and Admin

- **People views.** `/people` has five views: Members · By vertical · Leads · Everyone · Report. Report is for administrators only. Non-admins requesting `?view=report` get Members, and the report service is never called. Row ids are unique per (member, vertical), so peeks highlight one row.
- **Person tabs.** `/people/[memberId]` has Overview · Positions · History · Lifecycle tabs (`?tab=`).
  - Lifecycle only appears for viewers who may see it, and a denied or unknown tab falls back to Overview.
  - Archive moved to the rail's record-management section.
  - Correct-in-error deletes sit in `MoreActions`.
- **Admin nav.** Admin is now Access · Positions · Access review. The `?view=access` summary and the separate report page are gone.

## 2. Commands and actual results

At `aa706a6` (after the browser-review fixes). After the final-review fixes at `7d319d0`, `pnpm typecheck` and `pnpm lint` stayed clean, and the full suite passed 56 files and 318 tests.

| Command | Result |
|---|---|
| `pnpm typecheck` | Pass (no output) |
| `pnpm lint` | `Checked 254 files … No fixes applied.` |
| `pnpm worktree test` | 56 files, 317 tests passed (baseline at `7aab9d4`: 51 files, 295 tests) |
| `pnpm worktree build` | Pass. Only the known `ox`/viem "Critical dependency" warning. The first attempt failed inside `next/font`'s Google font loader (`Cannot read properties of null`), which is a fetch failure. An immediate retry passed. |
| `pnpm worktree generate` | `No schema changes, nothing to migrate` |

## 3. Chrome review

Run on `http://127.0.0.1:3004` against the claude demo database (seeded synthetic members).

- **Desktop** was 1440 × 722 (window 1440 × 900).
- **Mobile** was 390 px wide. Chrome would not shrink the window below desktop width, so mobile was checked in same-origin 390 px iframes.
- **Non-admin roles** used synthetic wallet and session rows created for Demo Avery (plain member, Development) and Demo Blake (Operations / Partnerships lead). These rows were removed afterwards.

| Screen | Role | Theme | Viewport | Result |
|---|---|---|---|---|
| Sidebar and account menu | Admin | Dark, light | Desktop | Pass after fix: account footer was off-screen at 722 px |
| ⌘K | Admin | Dark | Desktop | Pass |
| `/people` views, live search, peek | Admin | Dark, light | Desktop, mobile | Pass after fix: search lost focus after each update |
| `/people?view=report` (Research + Lead gives 0) | Admin | Dark | Desktop, mobile | Pass |
| Person record tabs and rail | Admin | Dark, light | Desktop, mobile | Pass after fix: rail rendered above content on mobile |
| `/admin/access` | Admin | Dark, light | Desktop | Pass |
| Removed routes | Admin | — | — | `/members`, `/admin/teams`, `/admin/teams/report` return 404; themed 404 page after fix |
| Sidebar | Plain member | Light | Desktop | Pass: no Admin, Organizations or Deals; My verticals shows Development |
| `/people` and `?view=report` | Plain member | Light | Desktop | Pass: no Report tab; `?view=report` renders Members |
| Person record | Plain member | Light | Desktop | Pass: no Lifecycle tab, `?tab=lifecycle` falls back, no Archive |
| Sidebar | Operations lead | Light | Desktop | Pass: Organizations and Deals present, no Admin |
| `/admin/access` | Operations lead | Light | Desktop | Renders the not-found page; this was before the 404 fix |

After the final whole-branch review (`7d319d0`), re-checked at 390 px in dark theme:

| Check | Result |
|---|---|
| Mobile drawer opens | Pass |
| Drawer close button clears the command trigger | Pass |
| Drawer footer stays pinned while the nav section scrolls | Pass |
| Account menu opens inside the drawer, theme items work | Pass |
| ⌘K from the drawer closes the drawer and focuses the combobox | Pass |
| Person record shows main content before the Properties rail | Pass |
| A vertical record (`/teams/[id]`) keeps its original rail-first order | Pass, the person-only rule no longer leaks |

Screenshots:

- `docs/design-review/ui-overhaul-p1-people-members-dark-desktop.jpg`
- `docs/design-review/ui-overhaul-p1-people-report-dark-desktop.jpg`
- `docs/design-review/ui-overhaul-p1-person-history-dark-desktop.jpg`
- `docs/design-review/ui-overhaul-p1-admin-access-dark-desktop.jpg`. This was captured while the synthetic review wallets existed, so Avery and Blake show wallet addresses; they have no wallets in the seed.

## 4. Keyboard pass

- **⌘K:** opens; focus stays in the input; two letters return scoped results; Enter opens the highlighted result; Esc closes.
- **`/` on People:** focuses the search. Typing filters without a button, and focus is kept across debounced updates after the fix.
- **Table rows:** ↑/↓ move between rows. Space opens the peek. Esc closes it and focus returns to the same row. Enter opens the full record.
- **Focus ring:** a focused row shows the ring around the whole row (after the fix).
- **Account menu:** opens from its trigger, and the theme radio items work.

## 5. Deviations from the spec

- **Person tabs.** There is no Activity tab yet. It waits for a permission-scoped person activity read, and `ActivityTimeline` lands in Phase 2.
- **CRM routes.** These move in Phase 2. Phase 1 only relabels them.
- **My Work count.** The open count in the sidebar lands in Phase 5.
- **Person header.** The person page passes no header badges. Archive is in the rail's record-management section; the spec allows either the "…" menu or the rail. The back link was dropped because breadcrumbs cover it.
- **`MoreActions`.** It is a native `<details>`, with Escape and outside-click handling added, not a Radix menu.
- **Keys.** Enter opens the record and Space opens the peek, per the spec. The plan's code had Enter open the peek.
- **Sign out.** It stays in Settings, not in the account menu. The spec's account menu holds settings and theme only, and sign-out already has a confirmed flow in Settings.
- **Spec §6 component items not scheduled by the Phase 1 plan** (raised by the final review). These carry into the Phase 2 plan:
  - `DataTable` column sorting.
  - `PropertiesPanel` inline edit when permitted.
  - Primary actions in the peek.
  - `DataTable` currently builds `?peek=` URLs itself. The spec has it emit row activation instead.
- **Breadcrumbs.** An area's exact path shows a single crumb. For example, `/crm/opportunities` shows "Deals".

## 6. Verification gaps

- Interaction behaviour has no automated coverage, because Vitest runs in a node environment and Radix portals render nothing under `renderToStaticMarkup`. This covers:
  - keyboard rows, `/`, debounce;
  - the peek's close and Back behaviour;
  - the combobox roles;
  - `MoreActions` dismissal.

  All of these were checked by hand in Chrome as recorded above.
- The `MoreActions` "…" menu on History, Positions and Lifecycle entries was not exercised in the browser. The seeded demo data has no deletable entries of these kinds.
- Mobile was checked in 390 px iframes, not on a real device or in a resized window.
- Non-admin dark-theme screenshots were not captured. Non-admin checks ran in light theme only.
- The browser review covered the admin, plain member and Operations lead roles. Project lead, vertical lead, board, applicant and alumni roles are covered only by the automated suites.
- Minor items deferred to the final review are listed in `.superpowers/sdd/progress.md`, which is local and git-ignored. They include:
  - `searchParams` assumed to be strings, so a repeated `?peek=` throws;
  - search filtering full project and meeting lists in JavaScript;
  - stale CSS for removed shell classes.
