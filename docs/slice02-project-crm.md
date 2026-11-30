# Slice 02: typed project-to-CRM relationships

## Outcome and preflight

Implemented explicit project/organization and project/opportunity associations,
permission-aware traversal in both directions, project relationship controls and
transactional identifier-only audits. No new navigation destination or domain outside
Slice 02 was implemented. PostgreSQL remains canonical.

Reviewed the Slice 01 report, migration 0009, project/CRM/identity/activity schemas,
project and Operations policies, services, shared record/form components, migration
runner and tests. Slice 01's project participation, responsible-vertical task FK,
project membership and assignment rules are compatible and unchanged.

Starting HEAD: `4fd266d`. The only pre-existing uncommitted work was
`docs/submissions/`; those artifacts were neither changed nor staged. No commits,
pushes, deployments, configuration changes, production migrations or paid services.

Before database writes, independently verified the fixed loopback demo/test databases'
safety markers and ten-entry migration journals. Only the marked synthetic demo and
disposable test databases were migrated. Resetting integration tests use the existing
NODE_ENV/URL/marker safeguards; organizational databases were never reset.

## Database and canonical relationships

New schema: `db/schema/project-crm.ts`, exported through `db/schema/index.ts`.
New migration: `db/migrations/0010_workspace_modules.sql`, snapshot
`db/migrations/meta/0010_snapshot.json`, appended journal entry 10.
Historical SQL and snapshots 0000–0009 remain unchanged.

```text
project --< project_organization >-- organization
               relationship_type = partner | sponsor | host
project --< project_opportunity  >-- opportunity -- organization
```

- `project_organization`: composite PK `(project_id, organization_id,
  relationship_type)`, real project/organization/member FKs, `created_by`,
  `updated_by`, `created_at`, `updated_at`, reverse `(organization_id, project_id)`
  index. A pair can have multiple distinct types, never the same type twice.
- `project_opportunity`: composite PK `(project_id, opportunity_id)`, real
  project/opportunity/creator FKs, `created_at`, reverse `(opportunity_id,
  project_id)` index. One opportunity may link to many projects.
- Both use restrictive FK behavior. Association removal deletes only the junction
  row. Existing entities and audit history remain.
- Migration 0010 is additive and requires no inferred/backfilled associations.
  Existing project/task/CRM rows and historical timestamps are untouched.
- Opportunity stage, owner, notes and follow-up live only on `opportunity`.
  Linking does not copy or modify them, establish a partnership, change the
  organization's status or create a `project_organization` row.
- Type changes preserve creation provenance and update the modifying actor/time.
  They reject collisions and missing/stale source types.

## Domain services and adapters

`lib/workspace/project-crm.ts` provides:

- `linkProjectOrganization`, `changeProjectOrganizationType`,
  `unlinkProjectOrganization`.
- `linkProjectOpportunity`, `unlinkProjectOpportunity`.
- `getProjectRelationships`: independently checks project and CRM access, projects
  only needed fields, returns no relationship data/counts/options without CRM access.
- `getCrmRelatedProjects`: filters projects in SQL before returning related rows.
  Organization traversal distinguishes direct typed links from links via opportunities.

Commands validate UUIDs and constrained types. Duplicate creates are rejected with a
safe domain error; SQL uniqueness also protects direct/concurrent writers. Commands
lock the project first using Slice 01's authorization service, then the active actor
and Operations grant, then the CRM target (opportunity before organization). This
serializes project permission changes, member archival, Operations revocation and
CRM archival with writes. Both authorities are re-resolved inside the mutation
transaction; client role flags and cached sessions do not authorize a command.

Reads use a fresh repeatable-read, read-only transaction so authorization and returned
rows share a snapshot. Revocations committed before a new request take effect on that
request. An already-running read uses its request's snapshot; links confer no grants.

`app/project-relationship-actions.ts` is the server-action adapter: existing
same-origin/session checks, a discriminated command schema, safe error messages and
layout revalidation after successful writes. No unrestricted SQL or new public API.

## Authorization matrix

Existing policy functions remain unchanged.

| Actor/access | Project relationship reads | CRM related-project reads | Link/type-change/unlink |
| --- | --- | --- | --- |
| Administrator | Yes | Yes | Yes, for active projects |
| Leadership without explicit project lead | Yes under existing broad read policy | Yes under existing policy | No |
| Explicit project lead + Operations lead | Yes | Only readable projects | Yes |
| Explicit project lead without CRM read | No CRM section/data/IDs/counts/options | Denied CRM traversal | No |
| Explicit project member + Operations member | Read only | Only readable projects | No |
| CRM reader/writer without project access | Project request denied | Inaccessible projects omitted in SQL | No |
| Archived or unknown actor | Denied | Denied | Denied |

CRM authority remains organization-wide for administrators/leadership and the
Operations vertical, as implemented before this slice. No new per-organization ACL
or expanded contributor privileges were invented. Owner names and follow-up dates
are shown only after CRM read authorization; notes, contact details and wallets are
not included in project relationship projections. Existing project directory and
vertical queries remain unchanged and expose no new CRM filters/counts.

## Audits and privacy

Reuses `recordWorkspaceActivity` and the existing `activity` table. Creation, type
changes and removal record actor, server timestamp, canonical project subject ID,
canonical target IDs and constrained previous/new relationship types.

Each audit is awaited in the association transaction. Injected audit failures roll
back all five mutation variants. No names, descriptions, notes, emails or other CRM
text are copied into payloads.

Association audits use subject type `project` and leave `organization_id` NULL.
They therefore do not enter CRM organization/opportunity feeds, which can be read by
people without project access. No general activity API or audit UI was added. A future
audit-query service must independently authorize both ends before exposing these
cross-domain payloads, even to someone who can read one subject.

## UI

Project detail has a Relationships section with organizations/types/relationship
owners and opportunities/stages/owners/follow-up dates, linking to canonical records.
Dual-authorized managers can link, change type and unlink using existing Radix
`FormDialog`/`WorkspaceForm` patterns. Controls are hidden for read-only users, and
server commands still enforce authorization on every submission.

CRM organization overview and opportunity detail show readable related projects.
Direct typed associations and opportunity-based connections are labeled distinctly;
a project may intentionally appear under more than one association. Archived CRM
links remain readable to authorized users and can be removed, but archived targets
cannot receive new links or type changes. Project archival preserves links and
makes them read-only, consistent with existing project mutation policy.

IBM Plex, neutral themes, existing purple/borders, responsive patterns and navigation
are reused. Only scoped row/heading CSS and explicit select labels were added.

## Verification results

Executed:

- `pnpm stage2:migrate`: passed on both marked local databases; 11 applied migrations.
- `pnpm stage2:test`: **141 tests passed across 29 files**. Includes Stage 2 membership
  CRUD/report, Slice 01 cross-vertical tasks/Kanban, existing CRM and new associations.
- `pnpm typecheck`, `pnpm lint`, `git diff --check`: passed.
- `pnpm stage2:build`: passed, with the existing nonfatal ox/viem dynamic dependency warning.
- `pnpm exec tsx scripts/slice01-replay.ts postgresql://aditya@127.0.0.1:55483/postgres`:
  passed actual fresh database replay, **11 migrations / 23 public tables**. Only the
  uniquely created temporary database was removed. The existing replay script now
  derives expected migration/table counts from the journal/latest snapshot.
- Two new migration tests replay from fresh and from populated 0009 fixtures in unique
  schemas inside the guarded test database. JSON comparisons preserve existing
  projects, nullable lead, cross-vertical task, participation, member grant,
  organization, opportunity fields and audits exactly. Slice 01's trigger and
  deferred lead FK survive. New association tables start empty.
- Eleven new integration tests cover many-to-many links, distinct types, opportunity
  identity/field preservation, duplicate rejection, invalid FKs/types, explicit
  dual authority for every command, restricted projections/choices/reverse traversal,
  CRM feed privacy, immediate revocation/archival, queued concurrent CRM revocation,
  archival behavior, creation/update provenance, audit rollback for every mutation,
  actual page rendering and real server-action origin/session/database authority.

Browser verification used a separate temporary port 3001 and the marked synthetic
demo; that verification server was stopped afterward. The pre-existing server was
not stopped. Created through the UI:

- Organization `daee97b1-4fa6-4585-9bbe-4f5113634481` (Demo Slice 02 Organization).
- Opportunity `2f275b6b-6de9-42d1-82ea-b5d6ec9a81cb` (Demo Slice 02 Workshop).
- Linked them to Slice 01 project `6cceacc4-42e4-48a4-8495-4c2297c88ef3`.

Verified partner-to-sponsor change, duplicate error, opportunity linking, both removals
and relinking, reload persistence, reverse canonical navigation, unchanged opportunity
notes and follow-up, keyboard Enter/Escape/select focus and return to trigger. Project
layout had no horizontal overflow at 320/390/768/1024/1440px. Light/dark screenshots
were inspected. A screenshot-before-hydration caret-style warning was isolated from
application behavior: a fresh hydrated page and keyboard/editor interaction emitted
no console errors. The Stage 2 report remained 2 assignments / 2 members / 1 lead;
no vertical memberships were changed. Synthetic CRM links remain for review.

Screenshots:

- [Project relationships, light](design-review/slice02-project-light.png)
- [Project relationships, dark](design-review/slice02-project-dark.png)
- [Mobile project, dark](design-review/slice02-project-mobile-dark.png)
- [Link dialog](design-review/slice02-link-dialog.png)
- [Organization reverse links, light](design-review/slice02-organization-light.png)
- [Opportunity reverse link, dark](design-review/slice02-opportunity-dark.png)

## Files changed

- `db/schema/project-crm.ts`, `db/schema/index.ts`
- `db/migrations/0010_workspace_modules.sql`, `db/migrations/meta/0010_snapshot.json`,
  `db/migrations/meta/_journal.json`
- `lib/workspace/project-crm.ts`
- `app/project-relationship-actions.ts`, `app/components/project-relationships.tsx`
- `app/projects/[projectId]/page.tsx`
- `app/crm/[organizationId]/page.tsx`, `app/crm/opportunities/[opportunityId]/page.tsx`
- `app/workspace-design.css`
- `tests/project-crm.test.ts`, `tests/project-crm-migrations.test.ts`
- `scripts/slice01-replay.ts`
- This report and the six screenshots above.

## Limits and recommended next slice

- Management is on project detail; CRM pages provide reverse read/navigation only.
- Selectors list active canonical CRM records without pagination. At larger volumes,
  add permission-aware server search using this service boundary.
- No association audit-history UI, payment/commitment subsystem, enrichment,
  integrations, insights, MCP, alumni or board-meeting functionality was added.
- Read authorization follows the existing global CRM policy, not new record-level ACLs.
- Audit history is the existing infrastructure, not a database-enforced immutable store.
- No production rollout occurred; release/migration requires separate authorization.

Recommended next slice after review: small typed project milestones and manually
maintained progress updates, preserving canonical tasks and current project visibility.
No next-slice implementation was started.
