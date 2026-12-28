# UI overhaul, Phase 2 (Organizations, Contacts and Deals)

Branch `feat/ui-overhaul-phase2`, based on the audit fix `a4b7c43`. Local only: nothing is merged, pushed or deployed, and hosted QA stays on `59b50ce`. Colors, fonts, database schema and permission rules are unchanged.

## What changed

| Area | Now |
|---|---|
| Addresses | `/crm` is `/organizations`; `/crm/pipeline` is `/deals`. Old addresses show "Page not found". |
| Wording | Organizations and Deals on every page. Database and code names are unchanged. |
| Forms | A failed save keeps the typed text and says what to fix. |
| Shared table | Column sorting kept in the address, and actions in the row preview. People uses it too. |
| Organizations | Views: Active, Contacts, Archived. Search, owner filter, sorting, preview. |
| Deals | Views with counts: Open, Overdue, Next 7 days, Dormant and closed. Filter by stage and owner. |
| Organization page | Tabs: Overview, Contacts, Deals, Projects, Activity. Archive sits apart under Record management. |
| Deal page | Tabs: Overview, Activity. Stage can be changed from the properties panel. |
| Activity | One shared timeline. It names changed fields and never shows their values. |

`listContacts` is the one new read. It requires CRM read access and returns active contacts of active organizations.

## Choices to know about

- Only a deal's stage can be edited quickly. It sends the stage alone, so it cannot undo someone else's other changes.
- The Deals page has its own Add deal button, which asks for the organization. The plan did not list it.
- The `returnTo` link parameter was dropped. Closing a preview keeps the filters and sorting.
- Styles used only by the old pages were removed from `globals.css` and `workspace-design.css`.

## Checks

At the final code commit: 535 tests in 71 files pass, and typecheck, lint and build pass. No schema files changed.

Reviewed in Chrome with synthetic records in the local demo database:

| Role | Checked | Result |
|---|---|---|
| Administrator | All pages, sorting, filters, preview, stage edit, failed save. Dark and light desktop; light at 390 px. | Pass |
| Operations Lead | Create an organization and a deal by keyboard, then archive the organization. Dark desktop. | Pass |
| Operations Member | Reads everything, with no edit controls. Light desktop. | Pass |
| Ordinary member | All five page types show "Page not found", with no CRM names in the response. Dark desktop. | Pass |

The review found and fixed: an "Overdue" label separated from its date, a cramped phone sort menu, off-screen column headers that could still take keyboard focus, and an over-prominent Save button.

## Gaps

- Chrome would not shrink to 390 px. Phone width was checked in 390 px frames through a temporary local proxy that removed the framing and content security headers. Role sessions used the same proxy. No real phone was used.
- Dark theme at 390 px, and phone width for roles other than administrator, were not checked.
- The archive confirmation was clicked by script, not by keyboard.
- The form action tests and the new page tests were not seen failing before the code was written.
- No screen reader was used.
