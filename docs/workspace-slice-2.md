# BoilerBlockchain Workspace: Slice 2

This slice implements the existing-screen redesign authorized after review of
Slice 1. The supplied image is used for page composition and working-surface
hierarchy, not as permission to populate unimplemented modules with fake records.
The Slice 1 source checkpoint is preserved at
`/private/tmp/boiler-workspace-slice1-checkpoint/` (130 source files, archive and
SHA256 manifest). The original known-good Stage 2 checkpoint remains intact.

## 1. What changed

| Screen | Before | Implemented layout |
| --- | --- | --- |
| Administration | Member-by-team matrix with a select/save pair in every cell | Compact member directory with Name, Organization role, Teams, Status and contextual access action; name search, database-derived team filter, role filter and sorting |
| Access editing | Sixteen visible membership controls for the four-member demo | Right-side, focus-managed editor for one member; real current assignments; save per team; destructive confirmation; pending/error feedback |
| Membership Report | Separate page with loosely composed summary/filter elements | Administration view tabs, aligned SQL-derived count summary, filter strip and readable result table; existing URL filters and data behavior retained |
| Relationships | Organization list beside a permanently visible creation form | Full-width searchable/sortable directory with owner filtering, website, owner, added date and status; one New relationship action opens a focused dialog |
| Pipeline | Stage-grouped panels | Compact opportunity table with organization, owner, stage and follow-up; existing server-side stage/owner/date filters; local search/sort and URL-persisted filtering |
| CRM record pages | Large creation and editing forms permanently occupying the record | Contact/opportunity creation and organization/opportunity editing in shared dialogs; properties, related records and actual persisted activity remain readable |
| Overview | Navigation link list | Reference-style summary row and attention/recent-record columns using existing authorized CRM and membership records; links lead to their underlying directories/records |

Overview uses existing authorized queries for active relationships, overdue and
upcoming CRM follow-ups, and administrator-visible active members. Members without
CRM access see only their own team assignments/lead roles. Recent relationships
use actual creation timestamps and are labeled "Recently added", not invented
updates. The refreshed timestamp describes this page read. There are no hardcoded
metrics, tasks/events/decisions, imported chat feeds or external integrations.

The sidebar now has only the implemented parent destinations. Pipeline and the
Membership Report are available through their directory's view tabs; their parent
sidebar item remains selected on child routes. No routes were removed.

Shared interaction changes:

- Reuse existing page headers, badges, avatars, table regions, pending buttons,
  empty/error states, native controls and installed Radix dialogs.
- Add SectionTabs, DirectorySearch and DirectorySort to the existing shared UI
  file; add one shared form dialog/completion context.
- Dialog inputs receive initial focus. Escape/cancel restores focus. Server-action
  forms close after completion even when redirecting to the same record URL.
- Access editor closing is blocked during an assignment write and its server
  refresh; controls show pending state. This addresses the earlier immediate
  navigation/post-save refresh race in the edited workflow.
- Desktop tables become labeled mobile rows. Because mobile table headers are
  visually hidden, separate visible mobile sort controls remain available.
- Tablet tables keep the identity column visible while scrolling. Modal content
  scrolls within the viewport. Typography/theme tokens remain IBM Plex and the
  restrained neutral/purple palette from Slice 1.
- Retire CSS for the replaced matrix, workspace-link cards and stage panel layouts.

## 2. Files and routes

Existing routes changed:

- `/` — `app/page.tsx`.
- `/admin/teams` — `page.tsx`, `team-access-table.tsx`, `membership-control.tsx`.
- `/admin/teams/report` — `app/admin/teams/report/page.tsx`.
- `/crm` — `page.tsx`, new `organization-directory.tsx`, `create-organization.tsx`.
- `/crm/pipeline` — `page.tsx`, new `pipeline-directory.tsx`.
- `/crm/[organizationId]` and `/crm/opportunities/[opportunityId]` — existing page files.

Shared files:

- `app/components/app-shell.tsx`
- `app/components/ui.tsx`
- `app/components/filter-form.tsx`
- `app/components/pending-submit.tsx`
- New `app/components/form-dialog.tsx` and `form-state.tsx`
- `app/globals.css`

Verification/documentation:

- New `tests/workspace-ui.test.ts` (4 database-backed/presentation tests).
- `tests/ui-navigation.test.ts` (contextual navigation coverage).
- New `scripts/slice2-seed.ts` (fixed-target synthetic demo fixtures).
- `docs/workspace-slice-2.md` (this record).

There are no new page routes or dependencies.

## 3. Database migrations

**None.** No schema, migration, database client, API route, auth service, policy,
membership service or CRM service changed compared with the Slice 1 checkpoint.
Hash comparisons independently confirmed those protected source paths unchanged.

`POST /api/admin/team-memberships` still receives the same memberId/teamId/role.
Grant/update retain the existing transactional upsert. Revoke physically deletes
only the membership row. The report still invokes the same SQL filter/count
function and database-derived team options under its read-only snapshot.
CRM continues to archive records and retain their history.

## 4. Permissions

**No authority was added or broadened.** Existing guards and services continue to
check read/write authority. The new Overview uses the same service guards and
scopes its direct team-membership query to the current principal. Administrator
roster and request-count reads are guarded by `canManageMembers`. The directory's
client-side search/sort runs only over rows already authorized on the server.

New tests verify that ordinary members cannot see CRM records or organization-wide
member counts through Overview, CRM readers do not receive creation actions, and
archived members/organizations do not inflate the active summaries. Existing
leadership-policy findings from Slice 0 remain unchanged for later module design.

## 5. Verification

Final automated results:

- `pnpm stage2:test`: **94 tests passed across 21 files**, including all existing Stage 2 tests.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm stage2:build`: passed; the existing ox/viem dynamic-import warning remains.
- `git diff --check`: passed.

All tests use the separately marked disposable test database. Visual/browser
verification uses the marked local demo database only. A source hash comparison
against the Slice 1 checkpoint confirmed no protected backend file changed.

Actual browser checks:

- Casey: no Research assignment -> member -> reload/read -> lead -> Research/Lead
  report counts 1/1/1 -> confirmed revoke -> reload/No access.
- Confirmation initially focused Cancel. Cancelling sent zero POST requests;
  confirmed revoke sent one POST. Focus returned to the exact save control.
- An intercepted delayed membership POST verified that Escape did not close the
  pending editor. Done became available after completion/refresh.
- A synthetic intercepted HTTP 500 showed the inline error, aria-invalid=true,
  enabled retry, and correct editor focus return. The interception made no DB write.
- Member name search, team-filter empty state, clear recovery, desktop sort and
  mobile name sorting were exercised. No force-click was used to bypass the hidden
  mobile header; a real mobile sort control was added instead.
- Created a synthetic organization, contact and opportunity through the actual
  forms. Same-page dialogs closed on completion.
- Updated organization description, opportunity stage, owner (Demo Blake) and
  notes. Reload showed the persisted values.
- Applied stage + owner pipeline filters and reloaded with selections preserved.
- Cancelled then confirmed opportunity archival, then archived its organization.
  The organization appeared in the existing Archived directory (the action's
  existing redirect is `/crm?view=archived`).
- Independent PostgreSQL SELECTs found zero Casey memberships, the two original
  demo assignments, and both verification CRM rows retained with archive timestamps.
- Contextual editor/create-dialog capture pass: 16 additional theme/width checks, no internal horizontal overflow.
- Observed invalid report-filter recovery and a Research/Lead zero-match report at 320px; all three SQL counts were zero.
- Final route capture pass: 64 combinations (8 routes, 4 widths, both themes),
  no document overflow, no visible internal product name and no new console errors.

The initial new Overview tests detected missing summary accessibility labels;
those were corrected and the subsequent full suite passed. A later mobile check
identified that sort controls inside hidden headers could not be clicked; the
visible mobile control resolves that interaction gap. Earlier interrupted/stale
local dev processes were inspected and restarted before visual verification.

## 6. Screenshots and demo data

Finished captures are in ignored `.playwright-mcp/`:

`slice2-final-{overview,administration,membership-report,relationships,pipeline,organization,opportunity,settings}-{light,dark}-{1440,834,390,320}.png`

The primary layout screenshots are actual browser captures with loaded fonts and
resolved themes. Only Next's development-tools portal is hidden during capture;
application elements remain visible. Caret styling is preserved.

Additional contextual captures:

- `slice2-final-access-editor-{light,dark}-{1440,834,390,320}.png`
- `slice2-final-new-relationship-{light,dark}-{1440,834,390,320}.png`
- `slice2-member-save-error-320.png` (synthetic error state).
- `slice2-final-report-{invalid,empty}-light-320.png` (report recovery states).

The optional fixture script targets only the fixed loopback `bum_stage2_demo`
role/database on port 55483, verifies the demo marker before importing the app,
and calls the existing authorized CRM services. It adds five explicitly Demo
organizations, contacts, opportunities and scheduled follow-ups. Reserved `.example`
domains prevent confusion with real partners. Existing records/edits and archived
fixtures are retained on repeat runs. No production `.env` is read or used.

Run, only after the existing safe Stage 2 setup:

```sh
pnpm exec tsx scripts/slice2-seed.ts
pnpm stage2:dev --hostname 127.0.0.1 --port 3000
```

Use `http://localhost:3000` consistently in the browser; the previously documented
127.0.0.1/localhost redirect behavior remains unchanged. The browser-created
verification organization/opportunity are archived in this disposable demo only.

## 7. Remaining scope and limitations

- Full project/task/calendar/meeting/document modules, My Work, saved views and
  their operational metrics remain later slices. Their mockup destinations are
  not exposed as functional links.
- The reusable full Record Detail architecture remains Slice 3. This slice moves
  existing CRM forms into focused dialogs while preserving existing detail queries.
- Current member/relationship searches and name sorting operate on already loaded
  authorized rows. Server pagination/large-roster optimization is not introduced.
- "Last active" and generic "Last updated" columns are omitted where the model
  does not supply truthful values. Added/joined dates use persisted timestamps.
- Full screen-reader certification, automated pixel-diff CI and production
  performance benchmarking remain hardening work. Real browser responsive/focus
  checks were performed; no new audit dependency was installed.
- No commit, push, deployment, production-data changes or schema migration occurred.

OpenAI Codex assisted with implementation, synthetic browser/SQL verification,
screenshots, tests and this documentation. Include the assistance in the Stage 2
submission disclosure alongside the previous implementation work.

The local app was stopped before the passing production build, then restarted
for review at `http://localhost:3000`. The synthetic PostgreSQL cluster remains
available. Work stops at Slice 2; no new domain modules were implemented.
