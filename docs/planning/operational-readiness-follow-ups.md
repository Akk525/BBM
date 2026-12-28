# Operational readiness follow-ups

Open items from the [accepted candidate](../operational-readiness-closeout.md). None blocks
synthetic-only hosted QA. Each needs its own approval before work starts.

| # | Item | Today | What would close it | Needed before |
| --- | --- | --- | --- | --- |
| 1 | No test for the wrong project name | Fixed and checked in Chrome. Undoing the fix leaves every test passing. It was a wrong label, never a project the viewer could not read | A rendered test of an open vertical-only task, viewed by someone who cannot create vertical tasks. Also a check that boards only name projects their viewer can read; `final-names.test.ts` in the acceptance evidence does this | The next change to the task board |
| 2 | Nothing detects a wrong audit privilege by itself | A person must run `scripts/deployment-preflight.ts`. Without it, readiness and bootstrap both succeed | Run the preflight as part of deployment, or make bootstrap refuse | Production |
| 3 | Outages fill the log | Every failed request logs a stack trace. A search for wallets, cookies, passwords and a sample name found none | One short line per outage or per interval, still without private data | Production monitoring |
| 4 | Someone who knows a wallet can delay its owner's sign-in | Five attempts a minute are counted before the signature is checked. No access is gained, and existing sessions continue. **Accepted for the pilot** | Count only correctly signed attempts against the wallet, with a separate limit on bad ones | Use beyond the pilot |
| 5 | Denied access requests are never deleted | The 90-day policy is adopted, not built | The [listed requirements](deployment-readiness.md#access-request-retention) | 90 days after the first real denial |
| 6 | Next.js carries a local patch | React bundled with Next.js 15.5 can lose a wake-up, which left save dialogs on "Saving…". The [upstream fix is applied as a patch](dependency-patches.md) | A Next.js release that includes the fix, with the patch removed and both checks passing | Any Next.js upgrade |
| 7 | One slow save on hosted QA | Creating an organization took 3.5 s once on 2026-12-28, then about 0.4 s twice. Cause unknown. Page loads two minutes earlier took 2–4 s while the browser was prefetching several pages at once | Measure hosted saves with and without prefetching before changing anything | Production sizing |
| 8 | Organization, contact and deal forms lose typed text on failure | They do not use the shared form. A failed save shows the page's error screen instead of a message in the dialog. Saves that work are unaffected | Move them to the shared form. Fits UI overhaul Phase 2 (CRM) | UI overhaul Phase 2 |
| 9 | Every build downloads IBM Plex from Google Fonts | `next/font/google` in `app/layout.tsx` fetches it at build time. A hosted build failed on this on 2026-12-28 and an unchanged retry passed. The previous version kept serving. Any build can fail this way, including an urgent one | Font files kept in the repository and loaded with `next/font/local`, and a build that passes with Google Fonts blocked | Production |
| 10 | Validation messages are written for programmers | Saving a decision or action item whose title is only spaces shows "String must contain at least 1 character(s)". The typed text is kept. The message comes from the validation library, so other fields may do the same | Plain messages that name the field, such as "Enter a title.", for every form, with a test | Inviting real members |
| 11 | Edit task left changes out of the audit | Found in hosted QA on 2026-12-28. **Fixed on `feat/operational-readiness`, not merged or deployed.** `saveTask` now records a status change with its old and new value, and names a changed title, description, priority or due date without its value | Merge, deploy, and repeat the hosted check: edit a task's status and title, then confirm both entries | Real records |
| 12 | Other edits with no audit entry | Seen in the code while fixing 11, not tested. In `lib/workspace/service.ts`, project edits other than the lead vertical, project archiving, vertical edits, events, documents and vertical meetings call no audit | Decide which need one, then add them the same way | Real records |

## Interface observations from hosted QA

Recorded 2026-12-28 for the UI overhaul. None is a defect in permissions or data.

| Observation | Finding |
| --- | --- |
| Sidebar cut off on short windows | At 601 to 722 px of height the lower links, including Calendar and Documents, need scrolling and nothing shows that they are there. Add a visible cue or tighten the spacing |
| Home says "Upcoming events: 0" while board meetings are due | The number counts calendar events only. Meetings are separate records and appear in Home's Upcoming list and in Calendar. Decide whether to count meetings or rename the tile |
| Home shows "null · Meeting" for board meetings | In Home's Upcoming list, the text beside a board meeting starts with "null" because board meetings have no vertical. Display only, and shown only to people who can already see the meeting. Show "Board" or leave the vertical out. The meeting line is built in `app/page.tsx` |
| No "Restricted" label on the project page or in My Work | Presentation only. The task query already leaves restricted items out for anyone without board access, on every surface. Tested in `board-meetings.test.ts`, `board-meetings-surfaces.test.ts` and `task-consistency.test.ts`. Board members would benefit from the label, so they do not mention a restricted item to others |

Also open and minor: static files carry no HSTS or policy header, and IPv4 addresses written in
hexadecimal IPv6 form share one limit.

**Acceptance was not independent.** The session that wrote the corrections also performed final
acceptance. It reran the original unmodified probes, added new ones, and undid each fix to test the
tests. Consider a separate reviewer before production.
