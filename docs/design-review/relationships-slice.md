# Relationships slice and approved-foundation polish

Scope: the requested shell/Overview polish, Relationships directory, quick
inspection, and canonical relationship detail. Stopped for visual review before
Administration or new organizational modules. No deployment or push.

## Design alignment

Used the two original composite references and the approved shell/Overview
checkpoint. Inspected the running directory and detail before editing:
[directory baseline](relationships-before-light.png),
[detail baseline](relationship-detail-before-light.png).

| Gap | Result |
| --- | --- |
| Theme icon/text overlap | Native Light/Dark/System select with no overlaid icon; readable labels also remain visible on mobile |
| Equal Overview panel heights | Content-driven panel heights; observed 199px attention and 269px updates on the local fixture, identical across themes |
| Loose Overview rows | Reduced row padding; full-width native links with matching hover/focus styling and inset focus rings |
| Tall directory rows, uppercase headers | Compact table with normal-case labels, restrained metadata and owner avatars |
| Name-only navigation | Native link hit area covers the row; external websites and inspection controls remain separate interactive targets |
| Lost directory context | Search, owner and sort live in URL state; record return links preserve that context, including across tabs |
| Large disconnected detail panels | Record header, supported tabs, content-driven main sections and a persistent right properties panel |
| No quick inspection | Focus-managed right drawer using already authorized directory data; Open record uses the same canonical route as all other links |

No speculative Type/Stage directory filters, team properties, priority, documents,
or opportunities were added to fill the reference layout. The organization schema
does not currently support those reference properties. Existing active/archive
views and owner filtering remain available.

## Components and routes changed

- `app/components/theme-selector.tsx`: retained preference storage/subscription;
  removed the overlapping decorative icon.
- `app/globals.css`: scoped Overview polish and Relationships density, rows,
  drawer, record layout, properties and responsive states. The native theme
  control is shared with Settings and public pages.
- `app/crm/page.tsx` (`/crm`): Relationships styling scope; existing server reads,
  view tabs, authorization and creation dialog retained.
- `app/crm/organization-directory.tsx`: compact table, native full-row record
  links, URL-backed local filters/sort, and read-only quick inspection.
- `app/crm/[organizationId]/page.tsx`: canonical record header and Overview,
  Opportunities, Contacts and Activity views. Added an authorized read through
  the existing `listCrmOwners` service to resolve property/related-record owners.
  Follow-ups are derived from the already loaded opportunities.
- `app/crm/relationship-forms.tsx`: extracted the existing organization,
  opportunity and contact forms, with the same server actions, validation limits
  and confirmation behavior. No new mutation contracts.
- `tests/workspace-ui.test.ts`: detail reader/admin/ordinary-member coverage,
  archived read-only presentation, context return and external-return rejection.

`/crm/[organizationId]` remains the canonical record URL. `tab` changes the
supported content view; a validated local `returnTo` preserves directory context.
There is no duplicate detail page or alternate record store.

## Preserved behavior

No schema, migrations, service queries, server actions, API contracts, authentication,
permission policies, or Administration source files were changed. Directory
search/sort still operate only on server-authorized records; native History API
updates do not introduce new database filtering or requests. Existing organization
and opportunity canonical links and archival semantics remain intact.

Record and related-record creation/editing, contact notes, stage changes,
confirmed archival and persisted audit history remain database-backed. Archived
relationships and CRM readers receive read-only detail views; ordinary members
are rejected on direct detail access. Ownership is shown read-only because the
current organization update action does not provide an owner-edit contract.

## Verification

- `pnpm stage2:test`: **97 tests passed across 21 files**, including existing
  CRM, membership CRUD, SQL report, authentication and authorization regressions.
- `pnpm typecheck`, `pnpm lint`, `git diff --check`: passed.
- `pnpm stage2:build`: passed. The existing ox/viem dynamic-import warning remains.
- Browser: search, owner filtering, empty results/Clear filters, name sorting,
  filter/sort persistence after reload, full-row click outside the title, keyboard
  Enter navigation, all four record tabs, and context-preserving return passed.
- Inspection drawer traps focus; Escape restores the originating trigger;
  Open record reaches the canonical record page.
- Browser writes used only the pre-existing marked synthetic demo database:
  created a verification relationship, edited its description, created/edited a
  contact with notes, created an opportunity with a follow-up, changed its stage,
  and verified persistence after reload. Contact archival confirmation focused
  Cancel first; Cancel and confirmed archival both worked. The verification
  relationship was then archived and confirmed read-only. Active directory
  returned to five records before final captures.
- Actual captures cover Overview, directory and detail at 1440px and 390px in
  both themes. Extra captures cover record tabs and quick inspection.
- Responsive checks cover 320, 390, 768, 834, 1024 and 1440px. A tablet overflow
  caused by the hidden inspection-column header was found and corrected by
  containing its absolute positioning. Final directory checks show no document
  overflow at these widths; the table can scroll within its own region.
- Original loading/error boundaries remain in use. New tests cover restricted,
  archived and empty-related-record states; browser coverage includes empty
  filter results and archived records.

Captures wait for fonts and settled layout. Only the Next.js development-tools
overlay is hidden. An initial mobile capture contained a stale-frame artifact;
it was regenerated after waiting for layout frames. Two browser scripts used
incorrect field/text selectors; corrected selectors passed. These did not require
product behavior changes.

## Actual browser screenshots

| View | Light | Dark |
| --- | --- | --- |
| Polished Overview, desktop | [Light](polish-overview-light-desktop.png) | [Dark](polish-overview-dark-desktop.png) |
| Polished Overview, mobile | [Light](polish-overview-light-mobile.png) | [Dark](polish-overview-dark-mobile.png) |
| Relationships, desktop | [Light](relationships-light-desktop.png) | [Dark](relationships-dark-desktop.png) |
| Relationships, mobile | [Light](relationships-light-mobile.png) | [Dark](relationships-dark-mobile.png) |
| Canonical detail, desktop | [Light](relationship-detail-light-desktop.png) | [Dark](relationship-detail-dark-desktop.png) |
| Canonical detail, mobile | [Light](relationship-detail-light-mobile.png) | [Dark](relationship-detail-dark-mobile.png) |
| Quick inspection | [Light](relationship-inspection-light.png) | [Dark](relationship-inspection-dark.png) |
| Opportunities tab | [Light](relationship-opportunities-light.png) | [Dark](relationship-opportunities-dark.png) |
| Contacts tab | [Light](relationship-contacts-light.png) | [Dark](relationship-contacts-dark.png) |
| Activity tab | [Light](relationship-activity-light.png) | [Dark](relationship-activity-dark.png) |

## Remaining differences and next slice

The references show richer relationship categories/stages and properties than
the current organization schema supports. Those are omitted rather than simulated.
The drawer provides quick read-only inspection; related work and editing use the
canonical full page. Contacts occupy a supported tab in place of the unimplemented
Documents tab. Last activity describes the latest returned audit entry, not an
invented organization update timestamp. History is limited to the existing latest
30 entries. Ownership and visibility remain read-only.

No claim of complete visual parity. Existing standalone opportunity detail and
Pipeline remain outside this redesign. Administration and organizational modules
are deferred. After approval, the recommended next existing-screen slice is
Administration directory/access editing and SQL-report visual alignment, preserving
the current membership contracts and permission boundaries.
