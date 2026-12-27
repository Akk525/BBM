# Board meeting pilot

Status: **not run.** This is the acceptance record for the [MVP](mvp.md) bar. Fill it in during two
real board meetings. Rehearsals with synthetic data do not count.

**Blocked until** a durable, backed-up environment with a real first administrator is approved. Local
databases are synthetic, and the hosted coursework copy must not hold board records. Wallet sign-in
must also be [fixed for hosted addresses](wallet-verification.md#record) first.

Roles: **Manager** runs the workspace (administrator, leadership or Operations lead). **Publisher**
creates and publishes action items (administrator or leadership). **Assignee** and **Observer** are
ordinary members without board access.

## Stop if

- Anyone without board access sees a board title, decision, restricted item or minutes link.
- A saved record disappears or changes unexpectedly.
- Someone keeps access after losing it.

Take minutes in the Google Doc, note what happened without copying confidential text, and report it.
The Doc stays the fallback and is never edited by the workspace.

## 1. Before the meeting

| Step | Owner | Expect | Result and evidence |
| --- | --- | --- | --- |
| Back up, then restore into a separate database | Administrator | Restored records match | Not run |
| Complete the [wallet verification](wallet-verification.md) on this environment | Administrator | All steps pass | Not run |
| Give attendees accounts, permissions and verticals | Administrator | Each person sees the right sidebar | Not run |
| Create the board meeting. Enter the time in **UTC** | Manager | Listed for board readers only | Not run |
| Add the agenda and the Google Doc minutes link | Manager | Link opens under the Doc's own access | Not run |
| Observer searches and browses for the meeting | Observer | Nothing appears | Not run |

Rehearse one limit: leadership can create an action item without a project only for a vertical they
lead. Otherwise link a project, or ask an administrator.

## 2. During the meeting

| Step | Owner | Expect | Result and evidence |
| --- | --- | --- | --- |
| Record attendance, including one remote or excused person | Manager | Counts match the room | Not run |
| Record each decision with its rationale | Manager | Appears in the decision register | Not run |
| Record action items with vertical, due date and a board-member assignee or none | Publisher | Each starts Restricted | Not run |
| Mark the meeting held and add the summary | Manager | Saved | Not run |

## 3. After the meeting

| Step | Owner | Expect | Result and evidence |
| --- | --- | --- | --- |
| Check Home, My Work, Calendar, search and projects | Observer | No board content or counts | Not run |
| Review the public wording, then publish one item. This cannot be undone | Publisher | Shows Published | Not run |
| Assign it to an ordinary member with access to its project or vertical | Publisher | Saved | Not run |
| Find the task in Home (if due soon) and My Work | Assignee | Present, with no mention of the meeting | Not run |
| Change its status | Assignee, if a project contributor or vertical lead | Same status in the meeting | Not run |
| Compare the workspace with the Google Doc | Manager | No missing decision or action | Not run |

## 4. The next board meeting

| Step | Owner | Expect | Result and evidence |
| --- | --- | --- | --- |
| Create the meeting and open earlier action items | Manager | The same tasks, not copies | Not run |
| Record a carryover review of the published task | Manager | Keeps its status at review | Not run |
| Change the task's status afterwards | Assignee | The recorded review does not change | Not run |
| Find an earlier decision and its rationale | Manager | Found without the Google Doc | Not run |
| Supersede one decision, if direction really changed | Manager | Both remain, linked | Not run |

## Outcome

| | Meeting 1 | Meeting 2 |
| --- | --- | --- |
| Date and commit | | |
| Manager and publisher | | |
| Steps passed, failed, skipped | | |
| Problems and follow-ups | | |

The pilot passes when both meetings are complete, no stop condition occurred, and every failed step
has a decision. Only then may [status](status.md) mark board meetings **operationally proven**.
