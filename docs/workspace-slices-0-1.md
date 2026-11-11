# BoilerBlockchain Workspace: Slice 0 and Slice 1

Scope: audit, checkpoint, design foundation and application shell only. Stop for
review before Slice 2. The supplied mockup informs visual hierarchy; its example
projects, tasks, notifications, search and activity are not implemented records.

## Slice 0: audit and baseline

### Existing implementation

| Area | Verified source and behavior |
| --- | --- |
| Framework | Next.js 15 App Router, React 19, TypeScript; server pages and Server Actions; native CSS; pnpm; Biome; Vitest |
| Database | PostgreSQL 16, Drizzle; seven existing migrations (`0000` through `0006`) |
| Identity | `person`, `member`, `wallet_identity`; roles `administrator`, `leadership`, `member`; member archival |
| Authentication | SIWE nonce/signature verification, HTTP-only sessions, idle/absolute expiry and revocation; Origin/Host checks; wallet mismatch guard; development-only local login |
| Teams | `team`, composite-key `team_membership`; multiple teams per person; fixed seeded standing teams; no team creation route or team directory |
| Membership CRUD | `/admin/teams`, `listTeamAccess`, `setTeamAccess`, POST `/api/admin/team-memberships`; administrator-only; transactional target/actor checks; upsert preserves join date; revoke physically deletes association |
| Membership report | `/admin/teams/report`; validated URL filters; SQL predicates and aggregate counts; database team options including empty teams; read-only REPEATABLE READ snapshot; invalid/empty/error states |
| CRM | Organizations, external contacts and opportunities; ownership, notes, follow-up dates, activity records; server-side read/write checks, edit forms and archival |
| Pipeline | `/crm/pipeline`; persisted opportunities, stage/owner/date filtering; stage-grouped results; authorized owner options |
| Home | Permission-scoped links and a real administrator-only pending access-request count; no operational dashboard yet |
| Settings | Wallet, actual team memberships, logout and all-session revocation |
| Onboarding | Access-request form/API and approval/denial domain functions; no administrator approval UI route found |
| Projects | Basic `project` and `project_membership` tables and authorization helpers exist. No project pages, task table, milestone table, dependencies, or cross-team project link table |
| Future modules | No implemented My Work, Calendar, meetings, decisions, document registry, organizational updates, or approvals dashboard |

Reviewed `docs/cs348-stage2.md`, migrations, schemas, tests/setup, disposable
scripts, membership/report queries, CRM service/actions, policy and guards,
session/SIWE code, middleware, existing pages, shell and shared components.

The current policy does not fully express the future permission model. In
particular, `canWriteCrm`, `canCreateProject`, and `canEditProjectTasks` currently
allow organization leadership broadly. Project visibility for ordinary members
uses explicit project memberships; team membership alone is not a project grant.
Resource-specific grants are not a generic implemented subsystem. These are audit
findings for the authorization design in later slices, not new permissions or a
claim that the requested future policy is complete. Slice 0/1 preserves all policy
behavior and adds no resource queries or mutation authority.

### Preserved checkpoint

Before application changes, a source archive was created at:

`/private/tmp/boiler-workspace-stage2-checkpoint-20261110-163653/`

It contains:

- `source.tar.gz`: 126 tracked and nonignored untracked source files, including
  all pre-existing uncommitted Stage 2 work.
- `manifest.json`: SHA256 per source file.
- `working-tree.patch`: tracked binary-capable diff against HEAD.
- `git-status.txt`, `baseline-results.txt`, and restoration instructions.

Archive SHA256:
`dfeb92076fe0d3c2b229e57ecd678cbee122c7cec436ba151ac8504b525aa11b`

Secrets, environment credentials, database data, Git history, dependencies and
build output are excluded. There was no commit, branch reset or stash. Extract
into a NEW directory for review/restoration instead of overwriting the current
working tree. The archive is a local temporary artifact; retain a copy elsewhere
if it needs to survive operating-system temporary-directory cleanup.

### Baseline results

Executed before changing application source:

| Command | Baseline |
| --- | --- |
| `pnpm stage2:test` | PASS: 78 tests, 19 files |
| `pnpm typecheck` | PASS |
| `pnpm lint` | PASS |
| `pnpm stage2:build` | PASS; existing ox/viem dynamic-import warning |
| `git diff --check` | PASS |

The already-running marked synthetic cluster at `/private/tmp/bum-final-ui`
provided separate demo/test databases on loopback port 55483. No application
`.env`, production database, or real club data was used. No migrations were run.
A restart attempt reported an existing server; it was left running and the fixed
Stage 2 scripts successfully verified the database markers before tests/builds.

Baseline screenshots at 1440px, light and dark, are in `.playwright-mcp/`:
`slice0-{overview,admin-teams,admin-teams-report,crm,crm-pipeline,settings}-{light,dark}.png`.
These are actual local browser captures, not mockups.

### Proposed route and component architecture

Existing route slugs stay stable. Proposed routes below are a plan, not links or
implemented destinations.

| Pattern | Current route | Proposed later slice |
| --- | --- | --- |
| Overview | `/` remains the existing scoped link page | Slice 6: authorized database-derived organizational overview |
| My Work | None | Slice 4: `/work`, assigned task/follow-up queries |
| Team directory/detail | None | Later module slice: `/teams`, `/teams/[teamId]`, authorized team creation |
| Project directory/detail | None | Slice 4: `/projects`, `/projects/[projectId]` |
| Relationships | `/crm`, `/crm/[organizationId]` | Slice 2/3: preserve slug and service; focused directory/create/detail interactions |
| Opportunity detail/pipeline | `/crm/opportunities/[opportunityId]`, `/crm/pipeline` | Slice 2/3: shared record layout and inspection |
| Calendar | None | Slice 5: `/calendar`, persisted events/deadlines only |
| Meetings and decisions | None | Slice 5: `/meetings` and authorized record pages; action items reference tasks |
| Documents | None | Slice 5: `/documents`, external-link registry |
| Administration | `/admin/teams`, `/admin/teams/report` | Slice 2/3: member directory plus contextual access editor; membership contract unchanged |
| Account | `/settings` | Shared appearance and security/session settings |

Maintain a modular monolith. Domain services remain responsible for scoped SQL
reads/aggregates and transactional writes. Each page, Server Action, API and
related-record lookup independently checks authorization. Link visibility is
never a grant, and board-wide read scope must not become blanket mutation scope.

Keep `app/components/ui.tsx` for page headers, avatars, badges, empty states,
scroll regions and skeletons. Existing pending, confirmation, error and filter
components remain shared. Slice 1 adds one `ThemeSelector` and a presentation-only
`lib/theme.ts`; no provider or component-library duplication is introduced.

In Slice 3, extract `DirectoryToolbar`, sortable `RecordTable`, authorized
`RecordDrawer` and `RecordLayout` from real redesigned directories/details.
Overview summaries, directory filters and record properties should share the same
tokens and headers. Avoid building unused general-purpose frameworks in Slice 1.
Saved views should be introduced only when query/visibility semantics are defined.

## Slice 1: design foundation

### Implemented

- Public product naming is BoilerBlockchain / Workspace, including browser title,
  sign-in, account settings and session text. Internal package/database/cookie
  identifiers are preserved for compatibility and do not appear in page copy.
- Existing IBM Plex Sans (400/500/600) and Mono (400/500) loading is retained.
- Semantic light tokens provide off-white background, white data surfaces,
  near-black type and subtle neutral separators. Dark tokens provide charcoal
  background and elevated dark surfaces rather than near-black layering.
- Purple remains restrained to brand, selected navigation, links, focus and
  important primary actions. Ordinary buttons remain neutral. No gold, gradients,
  glow, new shadows, metrics, notifications or fake global search were added.
- Shared control radius is 7px and panel radius is 8px. Sidebar width is 228px;
  toolbar height is 56px. Existing shared table, badge, dialog, skeleton, error,
  empty, input and action styles inherit the same tokens.
- Navigation groups use Personal, Organization and Management. Overview maps to
  `/`; Relationships and its Pipeline map to existing CRM routes; Administration
  and Membership Report map to existing protected team-admin routes.
- Knowledge, My Work, Teams, Projects and Calendar are omitted until implemented.
  This is a staged route rollout with explicit capability checks, not fake links
  or a new feature-flag service. Real current team memberships remain informational.
- Settings and the member account link remain at the bottom of the sidebar.
  Mobile uses the existing focus-managed Radix navigation drawer.
- The new native Theme selector offers Light, Dark and System in the toolbar,
  Settings and public auth pages. On narrow mobile the toolbar uses an icon-sized
  native select; the full labels are available when opened and to assistive tools.
- One shared external-store subscription keeps both selectors in sync. Preferences
  persist in `boilerblockchain-theme`, with fallback to the previous stored key.
  System clears the explicit theme attribute and follows CSS media queries live.
- A static trusted head script resolves persisted preference before hydration and
  paint. Storage being unavailable leaves system appearance usable; explicit
  choices remain usable for that visit even if they cannot be persisted.

### Changed files and routes

| File | Change |
| --- | --- |
| `app/globals.css` | Theme tokens, shared radii/type, shell, native theme control and mobile rules |
| `app/components/app-shell.tsx` | Staged navigation labels/groups, brand icon, account link, shared ThemeSelector |
| `app/components/theme-selector.tsx` | New reusable Light/Dark/System selector |
| `lib/theme.ts` | Preference parsing, pre-paint bootstrap, persistence and subscriptions |
| `app/layout.tsx` | Public title and head bootstrap; auth/data loading preserved |
| `app/settings/page.tsx` | Appearance section and public naming |
| `app/login/login-experience.tsx` | Theme selector and current-capability sign-in copy |
| `app/access-request/page.tsx` | Public auth-page theme selector |
| `app/page.tsx` | Overview and Relationships naming only |
| `tests/theme.test.ts` | Initialization, legacy preference, storage failure, live sync, cleanup and SSR tests |
| `tests/ui-navigation.test.ts` | Strengthen staged-route and naming assertions |
| `docs/workspace-slices-0-1.md` | Audit, architecture, implementation and evidence |

No new routes, API contracts, database migrations or permissions were introduced.
No backend business logic, schema, authentication, CRM archival, physical membership
deletion, SQL report filters/counts, dynamic team options, or safety tooling changed.

### Verification

Final checks:

| Command | Slice 1 result |
| --- | --- |
| `pnpm stage2:test` | PASS: 89 tests, 20 files; original 78 plus 11 theme tests |
| `pnpm typecheck` | PASS |
| `pnpm lint` | PASS |
| `git diff --check` | PASS |
| `pnpm stage2:build` | PASS; existing ox/viem dynamic-import warning remains |

The development server was stopped before the final build because Next dev and
build share `.next`. No extra dependencies were installed.

Actual browser verification used synthetic identities only:

- Eight routes (`/`, team access/report, CRM/pipeline, Settings, login, access
  request), four widths (1440, 834, 390, 320), both themes: 64 combinations with
  no document overflow or visible internal product name.
- Captures wait for fonts/theme. Computed typography uses IBM Plex Sans; existing
  Plex Mono remains attached to metadata. No new console errors appeared during
  the full route/theme capture pass.
- Light and Dark preferences survive reload; toolbar and Settings selectors sync.
  System follows emulated device changes live and retains the System preference.
- Saved Dark was applied with an emulated Light system while six application
  bundles were deliberately blocked, before React hydration. The static head
  initializer applied the dark attribute/background independently of those bundles.
- Mobile drawer traps focus, supports Escape and returns focus to Open navigation.
  Drawer navigation to Relationships works. The skip link receives a visible
  2px focus outline on keyboard Tab.
- Membership browser regression: grant Casey Research/member, reload/read,
  promote to lead, apply Research + Lead report filters, observe counts 1/1/1,
  reload with selections preserved, confirm revoke and reload to No access.
  Independent SQL readback observed zero Casey assignments and two baseline rows.
- Confirmation initially focuses Cancel; Escape returns focus to the exact Save
  control. Native role/report/theme select controls remain in use.
- A fast initial automation sequence raced the existing post-save router refresh;
  the repeat waited for the refresh to settle before navigating. This remains a
  workflow timing issue to consider when replacing the editor in Slice 2.
- Visual inspection caught intermediate button colors during manual theme changes.
  Removed their background/border transition so control contrast switches immediately,
  then regenerated all 64 route/theme/width screenshots.

Screenshots in ignored `.playwright-mcp/`:

- `slice1-{overview,admin-teams,admin-teams-report,crm,crm-pipeline,settings,login,access-request}-{light,dark}-{1440,834,390,320}.png`
- `slice1-navigation-dark-320.png`, `slice1-confirmation-dark-320.png` for mobile
  navigation and destructive confirmation (viewport captures, so fixed overlays
  are not distorted by full-page capture).

These are real rendered screenshots. Only Next's development-tools portal is
hidden during captures; application content is not hidden. Caret styling is left
unchanged to avoid screenshot-tool hydration artifacts. A full screen-reader,
Lighthouse or accessibility certification is not claimed.

### Deliberately deferred

Stop after this foundation for review. Slice 2 replaces the member-by-team matrix
with the requested searchable member directory and contextual access editor,
redesigns report/CRM/Pipeline interactions and focuses creation forms. Slice 3
introduces the shared directory, record page and inspection-drawer patterns.
Projects, tasks, meetings, calendar, documents and operational overview metrics
remain later work. No speculative data or destinations were added to make the
application appear finished.

The local synthetic app was restarted after the passing production build and
left available at `http://localhost:3000` for review. The previously running
synthetic PostgreSQL cluster was left running. No Slice 2 work was started.
