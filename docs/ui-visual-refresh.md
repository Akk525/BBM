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

## Checks run on the final code

Types, lint and production build pass. 551 tests in 72 files pass, and 11 extended acceptance tests. The fresh migration replay, the hosted sign-in script and the save-dialog script pass.
