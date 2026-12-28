# Visual refresh ("Bolder")

Branch `feat/ui-visual-refresh`, from `feat/ui-overhaul-phase2` `9e3e6ab`. Local only: not merged, pushed or deployed.

## What changed

- **Look.** Club colours, one colour band per section, block art, pixel badges drawn from names, pressable buttons, a phone bar for the five main sections. Styles live in `app/workspace-look.css`, loaded last. Colour never carries meaning alone; the words say it too.
- **Home** lists what needs you, with one action per row. Each finished item adds a block for the week.
- **Deals** have a next step, a "Followed up" button and a board view. **Organizations** have a main contact.
- **Projects** show milestones as a chain. A milestone whose tasks are all done offers "Add the block".
- **Meetings** have a live view: one agenda item at a time, with decisions, actions and notes typed as they happen.
- **Settings** cover name, look, animations, signed-in devices and access.
- **Loading, slow, missing and failed** screens share the block style. Animations stop when the device or the Settings switch asks for less motion.

## Second round, after the first look

- **No top bar on computers.** Breadcrumbs and the collapse-sidebar button are gone. Records have one back link in their colour band. Phones keep a bar with the menu button.
- **The menu fits without scrolling** in a 722 px high window with Admin shown. Shortcuts stop at three projects and two verticals; in windows under 700 px, only the current shortcut shows.
- **My Work** says how you are doing in one line, with blocks, instead of the summary box.
- **Tasks and milestones** are ticked rows. Editing, linking and archiving sit in a dots menu.
- **Archiving** asks in a dialog and sits with the record's properties, not in a section of its own.
- **Calendar** is built from blocks, with today in gold, times on items and date tiles for what is next.
- **Dropdowns** use the club style in browsers that support it, and a styled box with the system list elsewhere.
- The old tiny text sizes (8 to 11 px) are now 13 px.

## Shared surfaces touched

- Schema: migration `0014_deal_next_step_and_main_contact` adds `opportunity.next_step` and `organization.main_contact_id`. Both are optional. A deployment would include it.
- Services: `lib/crm/service.ts`, `lib/meetings/service.ts`, `lib/workspace/project-execution.ts`, and new `lib/auth/devices.ts`, `lib/members/profile.ts`, `lib/workspace/momentum.ts`.
- Authorization policies are unchanged. Each new action uses the existing checks.
- `middleware.ts` makes only `/blocks/*.svg` public, so signed-out visitors can see the artwork.
- The theme script changed, so its hash in `lib/http/security-headers.ts` changed with it.

## Screens checked in Chrome

"Desktop" is 1440 px, in the theme named. "Phone" is a 390 px frame, with no sideways page scroll.

| Screen | Dark desktop | Light desktop | Phone |
| --- | --- | --- | --- |
| Sign in | yes | | yes |
| Request access, and request received | request form | | yes |
| Home | yes | yes | yes |
| My Work | yes | yes | yes |
| People, person | yes | yes | yes |
| Positions, position | empty list | yes | yes |
| Organizations, organization | yes | record | yes |
| Deals table, board, deal, side panel | yes, except side panel | table, board, side panel | yes |
| Projects, project | yes | project | yes |
| Meetings, meeting | yes | yes | yes |
| Live meeting, and finished | live | yes | yes |
| Verticals, vertical, board | yes | verticals, board | yes |
| Calendar, event | yes | yes, and week | yes |
| Documents, document | yes | yes | yes |
| Admin: access, requests, positions, access review | yes | access, member panel, positions | yes |
| Settings | yes | yes | yes |
| Page not found | yes | yes | yes |
| Loading, slow connection | yes | | |
| Opening animation | | yes, markup placed by hand | |
| Page failed to load | | | yes, before its header was coloured |

Also checked as an ordinary member (Home, Meetings, Projects, Settings) and as an Operations member (Home). The ordinary member gets "Page not found" for a board meeting and for Deals, and the board meeting is absent from their Home and Meetings.

Used with synthetic records: follow up, mark a task done, move a deal, add a milestone block, add a meeting action, finish a meeting, rename yourself, change theme.

## Found and fixed while checking

- A loading screen at the root sent Home before the session check, so a signed-out session got a page that redirects instead of a real redirect. No records were sent. `app/page.tsx` now checks the session first. The hosted sign-in check covers it.
- Home called a finished meeting "Next meeting". Covered by a test in `tests/workspace-ui.test.ts`.
- On phones the page bands were several times too tall and filters did not line up.

## Known differences from the samples

- "Mark done" and "Followed up" have no Undo. Both can be changed back on the record.
- Entries typed in the live view are kept on the meeting, not on the agenda item.
- Actions from vertical meetings start unassigned.
- Deals move with a button, not by dragging.

## Not checked

- A real phone, Safari or Firefox, or a screen reader.
- A real wallet sign-in with the new screens. The hosted sign-in script signs with generated keys.
- "Log out" for a single device was tested by automated tests, not clicked.

## Second round: what was viewed

In Chrome: My Work, a project, Calendar and the board meeting in light; Home, People, an organization, a deal, a vertical's tabs, Calendar in all three views, the board meeting, Positions, a document, an event and Admin access in dark; My Work, Calendar, a project, the meeting, a person and an organization at phone size. Other screens share these styles and were not opened again.

## Checks run on the final code

Types, lint and production build pass. 551 tests in 72 files pass, as do the hosted sign-in script and the save-dialog script. The 11 extended acceptance tests and the fresh migration replay passed on the first round (`151f0b1`) and were not repeated: the second round changes no services or migrations.

## Third round: consistency audit

46 administrator screens and 13 as an ordinary member, plus their dialogs, were measured at six widths (1440, 1100, 900, 768, 390 and 320), with normal and with very long names. Text contrast was measured in both themes.

**Found:** 13 button variations, 4 field heights, 6 section-heading sizes, two different boards, record sections boxed on some pages and bare on others, tables that scrolled sideways, and about 10 screens that broke with long names.

**Now:** `app/workspace-components.css` is the one place that sets shared parts. It loads last, and its rules sit inside `:root:not(#_)` so they win over the older files. Change a button, field, heading, badge, table or board there. `tests/ui-components.test.ts` fails if an old button class or a mismatched "New" label returns.

**Wording:** a new record opens with "New …" and saves with "Create …". "Supersede" is now "Replace decision". The attendance tick is now a "Save" button. Filter labels: "Any stage", "All types", "All decisions", "All verticals".

**Result:** no page or dialog overflows with normal names, and no text fails contrast. Two cases remain, both only with an extremely long unbroken word: the vertical members table scrolls inside its box at 768px, and in the deal side panel at 1100px a long link can meet the "Followed up" button.

**Viewed as screenshots:** most screens in light at desktop and phone size, 16 in dark at both sizes. Still not checked: a real phone, Safari, Firefox, a screen reader.

**Checks:** types, lint and production build pass; 554 tests in 73 files pass; the hosted sign-in and save-dialog scripts pass. The 11 extended acceptance tests and the migration replay were not repeated; this round changes no services or migrations.
