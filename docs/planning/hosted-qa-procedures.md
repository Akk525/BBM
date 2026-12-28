# Hosted QA procedures

Status: **B, C, E, F and G done on 2026-12-28, with one audit defect found in B. A and D are partly done.** See [Results](#results). For `boilerblockchain-qa` at `59b50ce`, <https://workspace-qa.up.railway.app>.
For A to D, expected results were read from the code, not yet seen on the hosted site.

- Synthetic names and test wallets only. Start new records with `QA3`.
- Never enter a private key or seed phrase, or put a password in chat or a file.
- Record each result as Pass, Fail or Not run, with the time and browser.
- **Stop** if anyone sees something they should not, a record disappears, or a save hangs.
- **You** means only you can do it: wallets, phones and approvals.
- Parts E to G need separate approval each time they are run.

| Part | Who | Time-sensitive | Approval |
| --- | --- | --- | --- |
| A. Wallets and permissions (B and C fit inside it) | You, with an operator checking | No | No |
| B. Board meeting | You or an operator | No | No |
| C. Deals and milestones | You or an operator | No | No |
| D. Phone and narrow screens | You for the phone | No | No |
| E. Database restart | Operator | No | **Yes** |
| F. Restore into a separate database | Operator | No | **Yes** |
| G. Timed rollback | Operator | Old image kept 72 hours | **Yes** |

## A. Wallets and permissions

**Accounts:** A is the current administrator, in its own browser profile. B and C are empty test wallets,
in a second profile. QA has no local admin sign-in and no passcode.

**Prepare as A:** in the project `QA Test Project Alpha`, have one published and one restricted action
item. Copy the address of one board meeting, one organization and `/admin/access`.

| # | Who | Do | Expect |
| --- | --- | --- | --- |
| 1 | You | Settings → sign out as A, then sign in with a fresh signature | Home opens, Administrator shown |
| 2 | You | Profile 2: connect B and **reject** the signature | A clear message, still signed out |
| 3 | You | Connect B, sign, and request access as `QA3 Member B` | "This wallet is not linked to a member yet", then "Request received" |
| 4 | You | As B, open `/` | Sign-in page |
| 5 | A | Admin → Access requests → Approve B | B leaves the list |
| 6 | You | Sign in as B | Home opens |

Now change B's access as A in **Admin → Access**, and reload B's page after each change:

| # | B's access | B sees | B does not see |
| --- | --- | --- | --- |
| 7 | Member, no vertical, no project | Home, My Work, People, Projects, Meetings, Calendar, Documents | Organizations, Deals, Admin. The three copied addresses show "not found" or no access. Search and counts reveal nothing about them |
| 8 | Add as **Viewer** of the project | The project and its published action item | Any edit control, or the restricted item |
| 9 | Change to **Contributor** | Can edit project tasks and post updates | Milestone controls, or the restricted item |
| 10 | Operations / Partnerships: **Member** | Organizations, Deals and board meetings, read-only | Controls to change them |
| 11 | Operations / Partnerships: **Lead** | Can change deals, meetings and decisions | New action item and Publish in a board meeting |
| 12 | No vertical; permission **Leadership** | Can manage and publish board action items | Admin |
| 13 | Permission **Administrator** | Admin | |

| # | Who | Do | Expect |
| --- | --- | --- | --- |
| 14 | A | With B's Admin page open, set B back to Member. In B's open page, try to save a change | Refused. After reload, Admin is gone |
| 15 | You | In profile 2, switch the wallet from B to C without signing out | "Wallet changed" blocks changes |
| 16 | You | Switch back to B, quit and reopen the browser | Still signed in |
| 17 | You | Sign out as B, then press Back | No data shown |
| 18 | You | Sign in as C (Jeff) and request access. A **denies** it. Request again, and A approves | C has no access until approved |
| 19 | A | People → C → Archive account, while C is signed in | On reload C is signed out. Signing in says access has been removed |
| 20 | A | Approve Dan, set Dan to Administrator, and Dan signs in | Two administrators |

Leave A and Dan as administrators. Never remove A's permission: first administrator setup works only once.

## B. Complete board meeting

Run this **between steps 9 and 10 of Part A**, while B is an ordinary Member and project Contributor. A manages.

| # | Do | Expect |
| --- | --- | --- |
| 1 | A: New board meeting `QA3 Board Meeting`, Scheduled, with an agenda. Times are **UTC** | Opens the meeting |
| 2 | B: look in Meetings, Calendar, Home and search for `QA3` | Nothing |
| 3 | A: record attendance for A (present) and B (remote or excused) | Counts match. **B still sees nothing** |
| 4 | A: record two decisions with rationale | Both listed, and in Meetings → Decisions |
| 5 | A: create two action items: one in the project with a due date, one unassigned | Both Restricted. B sees neither |
| 6 | A: Edit meeting → Held, and add a summary | Saved |
| 7 | A: check the wording, then **Publish** the project item. It cannot be undone | Shows Published. The other stays Restricted |
| 8 | A: assign the published item to B | In B's My Work, with no mention of the meeting |
| 9 | B: change its status | The same status shows in the meeting |
| 10 | A: create `QA3 Follow-up Meeting`, find the published item under Previous action items, and Review it | Same task, not a copy |
| 11 | B: change the status again | The review keeps the earlier status |
| 12 | A: Supersede one decision | Both remain, linked |

This is a rehearsal. It does not count towards the [pilot](board-meeting-pilot.md).

## C. Deals and milestones

Run this straight after Part B, while B still has the same access.

| # | Do | Expect |
| --- | --- | --- |
| 1 | Organizations → `QA Example Org` → Add opportunity: `QA3 Sponsorship`, Sponsorship, a follow-up date | Listed on the organization and in Deals. Stage is Prospect |
| 2 | Open it, then Change stage | New stage in both places |
| 3 | Edit opportunity: change the notes | Saved after reload |
| 4 | Project → Relationships → Link opportunity | Listed on the project |
| 5 | As B without Operations access, open the project | **The deal is not shown**, and no count hints at it |
| 6 | Project → Add milestone: `QA3 Milestone`, with a target date | Listed |
| 7 | Link task on that milestone | Offers ordinary and **published** tasks. The **restricted** item is not offered |
| 8 | Link the published task | Shown under the milestone |
| 9 | As B (Contributor), open the project | Sees the milestone, no controls to change it |
| 10 | Unlink the task, then link it again | The task itself is unchanged |
| 11 | Remove the opportunity link | The deal still exists |

**Known:** deal and organization forms lose typed text if a save fails
([follow-up 8](operational-readiness-follow-ups.md)). Record it, but it is not a new failure.

## D. Phone and narrow screens

**Desktop browser:** set the width to 390, 600, 760 and 900 px. The layout changes at the last three.
Check in light and dark: Home, My Work, Meetings, one board meeting, Deals, one project, Admin → Access.

- [ ] No sideways scrolling of the whole page. Wide tables may scroll inside their own area
- [ ] The menu button opens the sidebar. Escape closes it and focus returns to the button
- [ ] Record decision and New action item: every field and the save button can be reached
- [ ] Focus is visible when using Tab

**Real phone (you):** resizing a desktop window does not test this.

- [ ] Sign in with Coinbase Wallet, and one other wallet if you have it. Record phone, system and app versions
- [ ] Returning from the wallet app finishes sign-in, without a second request
- [ ] With the keyboard open, save one decision and one action item
- [ ] Close the browser, reopen it: still signed in. Then sign out

## Values for E to G

```sh
P=20f62fba-1f2d-42a2-94a7-4b8280feda02   # boilerblockchain-qa. Check this before every command
E=7b64b5b8-a570-4d44-88fb-a3192c09e7f0   # qa
U=https://workspace-qa.up.railway.app
app() { railway ssh -p $P -e $E -s workspace -- "$1"; }
pg()  { railway ssh -p $P -e $E -s Postgres -- "$1"; }
PREFLIGHT='cd /app; pnpm exec tsx scripts/deployment-preflight.ts; echo "exit $?"'
```

Before each part, record health, readiness, preflight and row counts. Tell anyone else using QA.

## E. Database restart

**Effect:** the site cannot load or save data for perhaps 10 to 60 seconds. That is a guess; measure it.
No data should change. Run F's backup first.

1. Record the database start time and the application's start counter:
   `pg 'psql -U postgres -XAtc "select pg_postmaster_start_time()"'` and `app 'cut -d" " -f22 /proc/1/stat'`.
   The second is a counter, not a clock time. It only has to stay the same
2. In one terminal, watch both checks each second:
   `while :; do echo "$(date -u +%T) $(curl -s -m 5 -o /dev/null -w '%{http_code}' $U/api/health) $(curl -s -m 5 -o /dev/null -w '%{http_code}' $U/api/ready)"; sleep 1; done`
3. **Approval.** In another: `railway restart -p $P -e $E -s Postgres`, and check the name in its question.
   On 2026-12-28 this command kept waiting after the restart had finished. Judge by the watch loop
4. **Expect:** health stays 200. Ready becomes 503, then 200 by itself
5. Database start time changed. **The application's start counter did not**
6. Preflight `APPROVED`, row counts unchanged, one save works, and the administrator is still signed in

**If ready is not 200 after 5 minutes:** read the Postgres log. Do not redeploy, and do not touch the volume.

## F. Restore into a separate database

**Effect:** adds a second database, `workspace_restore`, on the same QA server. The application never
uses it. Needs about 11 MB; 4.5 GB is free. This proves the backup and the commands. It does **not**
prove recovery if the whole server or volume is lost, because both copies are on it.

Rehearsed first with a throwaway local PostgreSQL 16: all 40 tables, their owners and 219
constraints matched, and preflight refused the copy until step 4.

1. Back up: `pg 'pg_dump -U postgres -Fc workspace > /tmp/qa.dump && ls -l /tmp/qa.dump'`. Record the time
2. **Approval.** Create the empty database and its [grants](deployment-readiness.md#database), using the
   existing roles and the name `workspace_restore`
3. Restore, as the migrator role:
   `pg 'pg_restore -U postgres --role=workspace_migrator --exit-on-error --single-transaction -d workspace_restore /tmp/qa.dump; echo "exit $?"'`
4. Preflight on the copy. **Expect `REFUSED`** about audit entries:
   `app 'cd /app; DATABASE_URL="${DATABASE_URL%/*}/workspace_restore" pnpm exec tsx scripts/deployment-preflight.ts; echo "exit $?"'`
5. In `workspace_restore`, `SET ROLE workspace_migrator;` then `REVOKE UPDATE, DELETE ON TABLE activity FROM workspace_app;`
6. Preflight again: **`APPROVED`**. Then run it on the live database: still `APPROVED`
7. Compare every table's row count, the migrations and one meeting with its decisions. Record the total time
8. **Approval.** Remove `workspace_restore` and `/tmp/qa.dump`. Check the name twice: `workspace` is live

**Not covered:** signing in against the copy. That means pointing the live application at it, which is
a second outage and a secret change. Decide separately whether it is worth it in QA.

## G. Timed rollback

**Effect:** two short deployments. While rolled back, **the stuck save dialog returns**, so nobody
should save anything. Both versions use the same database schema, so no data changes.

| | Deployment | Commit |
| --- | --- | --- |
| Now | `d917a3f6-e904-4778-a414-225dff00bbb3` | `59b50ce` |
| Roll back to | `e13237d0-8561-45e2-9967-8ebb3c1ba17f` | `db9877d` |

**Deadline:** the Hobby plan [keeps a removed deployment's image for 72 hours](https://docs.railway.com/pricing/plans#image-retention-policy).
`e13237d0` was replaced on 2026-12-28 at 09:47 UTC. After **2026-12-31 09:47 UTC** Railway must rebuild
it, which is slower and needs Google Fonts ([follow-up 9](operational-readiness-follow-ups.md)). The same limit
applies to `59b50ce` once it is replaced, so do both halves in one sitting.

1. Record row counts and settings. Start the watch loop from E
2. **Approval**, covering both halves. Note the time. In Railway: `workspace` → Deployments → `e13237d0` → Rollback.
   The run on 2026-12-28 used Railway's redeploy of the earlier deployment, which reuses its build
3. Stop the clock when the new deployment is active and ready is 200. Check the version:
   `app 'grep -c "(workInProgressRootPingedLanes |= pingedLanes)" /app/node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.production.js'`.
   **1** is the old version
4. Preflight `APPROVED`, and the administrator still signed in. Do not test saves
5. Note the time. Return to `d917a3f6` the same way. The same check must now print **2**
6. Preflight, unchanged row counts and settings, then one decision and one action item saved
7. Record both times, any failed requests, and the new deployment IDs

**If the restore fails:** redeploy `59b50ce` from a clean copy with `railway up`. If fonts fail the build, retry.

## Results

| Part | Date and time | Tester | Browser or device | Result and evidence |
| --- | --- | --- | --- | --- |
| A | 2026-12-28 | Project lead on David's (B) screen, Claude on the server side | B's own browser | **Steps 7 to 14 passed:** member, Viewer, Contributor, Operations Member, Operations Lead, Leadership and Administrator. Restricted items, board meetings and CRM were refused until David joined Operations, which gave read-only access. Administration refused throughout. As Lead, David changed a deal and recorded a decision, and could not create or publish action items. With Leadership, David created and published one action item, was refused one without a project, and had no Admin. With Administrator, Admin opened. David's own session then set David back to Member while a second tab stayed open on Admin: that tab's save was refused (403), nothing was stored, and Admin was gone after a reload. One browser was used, so removal by a different administrator in a separate browser was not tried. Step 18 is partly done: Jeff's request (wallet ending d760) was denied. The resubmission came from Dan's wallet (ending 733e) by mistake and replaced Dan's details, so the pending request named Jeff belongs to Dan. **Do not approve it as Jeff.** Next: resubmit as dan from 733e, then as Jeff from d760. Steps 2, 15 to 17, 19 and 20 not run. Paused by the project lead on 2026-12-28. Steps 1 to 6: only B's request, approval and sign-in were seen in the records |
| B | 2026-12-28 | Claude | Chrome, as administrator | **Passed, with one defect:** the status change made through Edit task saved, and the review kept the earlier status, but no audit entry was written ([follow-up 11](operational-readiness-follow-ups.md)). Attendance and assignment gave David no access to the meeting. No meeting text in the audit |
| C | 2026-12-28 | Claude | Chrome, as administrator | **Passed.** Only published and ordinary tasks were offered for milestones. The linked deal is absent from everything David can read. Steps 5 and 9 were checked on the server, not on David's screen |
| D | 2026-12-28 | Claude | Chrome on a Mac | **Narrow screens passed; phone not run.** Seven pages at 390, 600, 760 and 900 px had no sideways overflow. At 390 px the menu, three meeting dialogs, focus return, and text contrast in light and dark also passed |
| E | 2026-12-28 09:42 UTC | Claude | Command line | **Passed.** Ready was 503 for 5.1 s and recovered by itself. Health stayed 200. The application did not restart. Preflight approved, records unchanged |
| F | 2026-12-28 09:38 UTC | Claude | Command line | **Passed.** Backup 0.1 s, backup to restored 2.5 s, about 20 s including the audit restriction and preflight. Business records, 40 tables, 219 constraints and all privileges matched. Three sign-in tables differed because an administrator signed in after the backup. Copy and backup file removed |
| G | 2026-12-28 09:46 UTC | Claude | Command line, then Chrome | **Passed.** Rollback 23 s, return 44 s, no failed check out of 266 on each address. Records and settings unchanged. One decision and one action item saved afterwards. Used `0364b9bd` and `d159d806` |
