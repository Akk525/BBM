# ADR 0004 · Board meeting authorization and task publication

Status: accepted for Cycle 01. Supersedes the meeting, decision, task provenance,
and derived activity portions of [ADR 0003](0003-authorization.md). ADR 0003
retains the historical context and the other resource policies.

Board meetings and their decisions are readable by active administrators,
leadership, and Operations members. Attendance records refer to canonical
members in V1. Attendance, assignment, project participation, discussion
links and task reviews grant no access. Vertical meetings retain their own
vertical authorization. Resolve related records independently and filter them
before returning IDs, search rows, counts, choices or audit data.

| Capability | Authority |
| --- | --- |
| Read board meeting and decisions | Administrator, leadership, or active Operations member |
| Manage board meeting, agenda, attendance, decisions and reviews | Administrator, leadership, or active Operations lead. Linked targets require independent read authority. |
| Create board-origin task | Administrator or leadership, with existing task creation authority for its project or responsible vertical |
| Publish board-origin task | Administrator or leadership, with existing task-write authority and explicit confirmation of the current reviewed content and audience |
| Read restricted board task | Board read and ordinary task read |
| Read published board task | Ordinary task read. Source disclosure requires meeting read. |

Action items use one canonical task UUID. Board origin is immutable. Each board
action item begins restricted. Publication is irreversible, preserves identity
and leaves origin and publication metadata behind the source authorization
boundary. Publication requires an active originating board meeting. Its archival
leaves any remaining restricted action items restricted and keeps the task and
its history subject to ordinary read permissions plus board access. Require fresh confirmation for subsequent project or responsible
vertical changes. Ordinary task status updates use the normal task policy.
Project milestone associations accept ordinary and published tasks and enforce
that requirement in the service and database.

Supersession and task reviews are historical relationships. A predecessor
remains superseded when its successor is archived. A review can refer to an
earlier origin or prior review of the same task. Authorized meeting history
can show independently readable archived tasks and projects. Ordinary task
surfaces retain their active scope.

Use one authorization snapshot for multi-query meeting views. Mutation lock
order is projects by ID, involved member rows by ID, canonical task when
applicable, meeting, then dependent rows. Write constrained audit payloads
with the mutation and require authorization on linked records before any
future audit projection.

The existing Google Doc stays intact and unsynchronized. Meeting records may
hold authorized external minutes links. Public product surfaces use
BoilerBlockchain Workspace.
