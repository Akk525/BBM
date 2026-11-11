# CS348 Stage 2 — requirements and assessment

Source: course assignment texts supplied by the student in the conversation on
November 11, 2026, titled “CS348 – Project – Stage 1” and “CS348 – Project –
Stages 2 and 3.” This records the Stage 2 requirements and applicable AI policy;
it is not an instructor approval
or a replacement for any course submission instructions.

**Stage 2 due: November 11, 2026. Stage 2 is 65% of the project grade.**

| Deliverable | Weight in project grade | Required evidence | App/demo assessment |
| --- | --- | --- | --- |
| Database design | 10% | Tables, primary keys, foreign keys; ERD not required | Show `person`, `member`, `team`, `team_membership` schema and explain composite PK/FKs. Full schema is under `db/schema/`; migrations and domain model remain available. |
| Demo requirement 1 (point a) | 25% | Insert, update, delete data on one table; discuss related source | Casey Research assignment: absent → member → lead → absent; show insert/conflict-update/delete code and persisted reads. |
| Demo requirement 2 (point b) | 25% | Filter data, display report before and after data changes; discuss related source | Research + Lead report: 0 → 1 → 0 matching assignments; show SQL joins, predicates, and counts. |
| Database-driven UI (point c) | 5% | Retrieve needed UI data from DB, such as dropdown entries; show code and/or query building it dynamically | Team query reads DB records; report maps those rows into dropdown options, including empty teams. |
| Total | 65% | **5–15-minute demo** for requirements 1 and 2 | Intended 9:30 demo fits; actual recorded length still needs checking. |

## Alignment with Stage 1 requirements 1 and 2

Stage 1 requirement 1 says the interface must add, edit, and delete data in
**one main table**, possibly with supporting-table changes. Its example treats
meetings as the main table and meeting organizers as supporting records. This
is more specific than Stage 2's “one of your tables”; the two texts should be
read together. The earlier assessment based on Stage 2 alone was too categorical.

For this demonstration, the feature is **team assignment administration**, and
the principal record being managed is `team_membership`: a member/team pair with
an editable role and persisted join time. `member` and `team` provide reference
records. The interface directly creates, edits, and physically deletes the
assignment, rather than only changing a supporting relationship while editing
some other entity. This is a reasonable fit for a main-table feature. However,
the assignment does not explicitly settle whether the grader will accept an
association table as the main table. That limited interpretation risk remains;
do not describe it as an explicit instructor approval or a proven failure.
No product feature has been added to work around it.

Stage 1 requirement 2 asks for a selectable report with matching data and
statistics. The team/role filters, joined assignment rows, assignment count,
distinct-member count, and lead count satisfy that description. Dropdown entries
come from the team table. Date ranges, average attendance, ages, GPAs and course
lists in the supplied examples are not mandatory fields or aggregate functions.

Only two main features are required; CRUD for every reference table is expressly
unnecessary. The Stack options are examples rather than an exclusive list, so
Next.js/TypeScript/PostgreSQL/Drizzle fits the web/database scope. The Stage 1
hello-world installation video was that stage's deliverable; it need not be
repeated in the Stage 2 recording. No project-proposal approval requirement
appears in the supplied Stage 1 text. Its example is a meeting invitation/RSVP
system; this demo focuses on internal team access and membership reporting.

## AI Usage policy applicable today

Documentation/code must include a section titled **AI Usage**, stating:

- Which AI tools were used.
- Which tasks they assisted with.
- How the student verified or modified the output.

All three must also be discussed in the recorded demo. Students remain
responsible for understanding and explaining their submission. They must review
and verify generated work, check official system documentation, and accurately
describe their own contribution; generated results/screenshots must not be
fabricated. AI-only understanding or minimal student contribution is not cured
by adding a disclosure paragraph.

The repository has an [AI Usage section](cs348-stage2.md#ai-usage). The recording
script includes the three disclosure points; personal review/contribution claims
must be completed truthfully by the student before recording.

## Stage boundary

Stage 3 is due December 11, 2026. Its detailed SQL-injection, meaningful-index,
transaction/isolation, final-demo and application-code/URL requirements are
separate from today's Stage 2 deliverables. Cloud deployment is optional extra
credit evaluated during Stage 3; no deployment or live-cloud requirement is
added to Stage 2. The shared AI disclosure policy still applies to today's demo.

## Official technical references checked during preparation

The source explanations were cross-checked against official documentation:

- [PostgreSQL 16 constraints](https://www.postgresql.org/docs/16/ddl-constraints.html):
  composite primary keys and foreign-key relationships.
- [Drizzle INSERT/upsert](https://orm.drizzle.team/docs/insert):
  parameterized values and `onConflictDoUpdate`.
- [Drizzle SELECT](https://orm.drizzle.team/docs/select):
  selected fields, filters, and aggregate expressions.

The student must read the relevant documentation and reconcile it with the
installed implementation themselves; this record does not assert that review
has already occurred.
