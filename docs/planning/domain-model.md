# BUM Domain Model

> Status: **accepted** — resolves [Wayfinder ticket #2](https://github.com/Akk525/BUM/issues/2).
> This is a conceptual model: a glossary and a set of relationship rules. It contains no
> schema, framework, or storage decisions — those belong to the stack ADR (#3) and the
> per-module implementation issues.
>
> **Shipped model, 2026-12-27.** Where this concept and the application differ, the schema in
> `db/schema/` and the [ADRs](adr/) apply:
>
> - **Not in the schema:** `Issue`, `Label`, `ResearchSource`, `ResearchFinding`, `Communication`,
>   `CommunicationThread`, `Comment`, `Link` and `SourceReference`. None is on the current roadmap.
> - **P2 and P4 changed:** `project_task` is the only work record. Relationships and provenance use
>   typed tables and foreign keys, not polymorphic links.
> - **Milestones** group canonical tasks. Tasks are archived, not hard-deleted.
> - **Added since:** participating verticals, project–CRM links, progress updates, outcomes, board
>   attendance and carryover reviews, membership history, positions and lifecycle.

BUM is the internal operating system for BoilerBlockchain. Its central principle is
**one organizational graph, with different views depending on who is looking at it**.
Projects, people, work, meetings, research, partners, decisions, and communications are
relational — not isolated databases.

---

## 1. Modeling principles

Five structural decisions shape everything below.

| # | Decision | Consequence |
|---|----------|-------------|
| P1 | **`Person` is a supertype**; `Member` and `ExternalContact` extend it. `WalletIdentity` is separate (`Member` has many). | Meetings, communications, activity, and provenance reference a `Person` uniformly. Multi-wallet is a later additive change, never a migration. |
| P2 | **`Task` and `Issue` are distinct entities**, not one `WorkItem`. | Different lifecycles, status vocabularies, and views. The only shared need — "My Work" — is a union query. |
| P3 | **`Project` is one entity** with a `type` and an enabled-module set. A "research initiative" is a `Project` of type `research`. | Team, Docs, Activity, Milestones, Tasks are built once and reused. Type-specific structure (research findings, education sessions) attaches when its module is enabled. |
| P4 | **Relationships are hybrid**: typed foreign keys for structural ownership; a single polymorphic **`Link`** table for cross-domain "relates to" edges; a separate append-only **`SourceReference`** for provenance. | 90% of queries stay simple. The associative graph stays open-ended without endless migrations. "Where did this come from?" is tamper-evident. |
| P5 | **Single-tenant.** BoilerBlockchain is the application, not a row. `Organization` models only *external* orgs. | No multi-tenancy. Internal structure is expressed with `Team`. |

---

## 2. Entity glossary

### Identity & access

| Entity | Definition | Key relationships |
|--------|------------|-------------------|
| **Person** | Any human BUM refers to. Abstract supertype — every Person is exactly one of Member or ExternalContact. | Referenced by Meeting attendees, Communication participants, Activity actor, Comment author, all ownership/assignment fields. |
| **Member** | A Person who can authenticate into BUM and hold memberships. Carries an **org permission** — one of `administrator`, `leadership`, `member` — as a direct attribute (exactly one org, one level). | has many `WalletIdentity`; has many `TeamMembership`, `ProjectMembership`. `archived_at` marks a departed member. |
| **ExternalContact** | A Person outside BoilerBlockchain — a partner's staffer, a sponsor contact. Cannot authenticate. Belongs to exactly one `Organization`. | belongs to `Organization`; appears in `Meeting` attendees, `Communication` participants, `Opportunity` correspondence. |
| **WalletIdentity** | An Ethereum-compatible address proven to belong to a Member via SIWE. A Member may hold several (multi-wallet is post-V1, but the model allows it now). | belongs to `Member`. |
| **Team** | A standing functional group: Development, Research, Education, Operations/Partnerships. Non-exclusive. | has many `TeamMembership`. |
| **TeamMembership** | Joins one Person (Member) to one Team with a `role` and a joined-at date. | `Member` ↔ `Team`. Resolved by the authorization model (#5). |
| **ProjectMembership** | Joins one Member to one Project with a `role`: `lead`, `contributor`, or `viewer`. | `Member` ↔ `Project`. Resolved by the authorization model (#5). |

> **Authentication is not authorization.** A proven `WalletIdentity` establishes *identity only*.
> Org access comes from a matching `Member` record; capability comes from the three
> membership layers above. An unknown wallet gets an access-request experience, never
> silent access. (Full rules: ticket #5.)

### Projects & work

| Entity | Definition | Key relationships |
|--------|------------|-------------------|
| **Project** | The primary unit of organized effort. Has a `type` (`development` \| `research` \| `education` \| `operations`) and an enabled-module set drawn from: `tasks`, `issues`, `board`, `milestones`, `research`, `docs`, `team`, `activity`. `status` values vary by type (research uses `Exploring → Researching → Synthesizing → Complete → Archived`). | has many `ProjectMembership`, `Task`, `Milestone`; (if `issues` on) `Issue`, `Label`; (if `research` on) `ResearchSource`, `ResearchFinding`. `archived_at`. |
| **Task** | A unit of ordinary organizational work — "send the sponsorship proposal", "book the room", "finalize Week 1 curriculum". Low-friction. Fields: title, description, `owner` (Person), due date, status. **Flat** — no subtasks. | belongs to `Project` (optional); `owner` is a `Person`; carries `SourceReference`s (e.g. created from a Meeting) and `Link`s (related Organization / Opportunity). Hard-deletable. |
| **Issue** | A unit of software-development work. Fields: `key` (immutable, human-facing, unique within its Project — e.g. `BUM-123`; generation scheme deferred to the dev-workspace ticket), title, description, status (`Backlog → Todo → In Progress → Review → Done`, plus `Cancelled`), assignee, creator, priority. Supports **child issues** via a self-reference. | belongs to `Project`; `assignee`/`creator` are `Person`; has at most one `Milestone` (typed FK); has many `Label`; `parent` is an `Issue`. Carries `SourceReference`s and `Link`s (related research, PRs, meetings). Hard-deletable. |
| **Milestone** | A dated checkpoint on a Project, any type. Fields: name, description, target date, status. Status is manual. Visible canonical linked tasks may provide a separate completion indicator. | belongs to `Project`; has many `Issue` (via the issue's FK). `archived_at`. |
| **Label** | A tag defined by and scoped to a single Project, applied to its Issues. | belongs to `Project`; many-to-many with `Issue`. Hard-deletable. |

> **"My Work"** is a read-model: the union of `Task` where `owner = me` and `Issue` where
> `assignee = me`, open, access-filtered. No new persistence.

### Research

| Entity | Definition | Key relationships |
|--------|------------|-------------------|
| **ResearchSource** | A single citable input to research — a paper, article, repo, conversation. Fields: title, url, kind, notes. | belongs to a research-module `Project`. |
| **ResearchFinding** | An extracted, reusable conclusion — *not* buried in a document. Fields: statement, detail, confidence. Reused elsewhere **by reference, never by copy**. | belongs to a research-module `Project`; carries `SourceReference`s to the `ResearchSource`s it draws from; referenced by other Projects / Decisions / Opportunities via `Link`. `archived_at`. |

> A **research request** ("Development asks Research to investigate wallet delegation") is a
> `Task` owned by the Research team with a `Link` to the requesting Project — not its own entity.

### Partnerships (CRM)

| Entity | Definition | Key relationships |
|--------|------------|-------------------|
| **Organization** | An external org: protocol, sponsor, company, university group, ecosystem body. Fields: name, description, website, `relationship_owner` (Person). | has many `ExternalContact`, `Opportunity`. Related projects / meetings / communications via `Link`. `archived_at`. |
| **Opportunity** | A specific line of engagement with one Organization. An org may have several at once. Fields: title, `kind` (`sponsorship` \| `collaboration` \| `workshop` \| `grant` \| `technical_partnership` \| `event`), `stage` (`Prospect → Contacted → Meeting → Pitching → Negotiating → Active → Dormant → Closed`), `owner` (Person), `next_follow_up` date. | belongs to `Organization`. Related projects / meetings / communications / decisions via `Link`. `archived_at`. |

> `next_follow_up` is a typed field, not a link — the deterministic "Needs Attention"
> dashboard queries it directly.

### Meetings and decisions

| Entity | Fields and relationships |
| --- | --- |
| Meeting | A typed vertical or board record with title, date, agenda, notes, optional authorized minutes links, and board status where applicable. Typed links record discussed verticals and projects. |
| Attendance | Member-only V1 fact about attendance and status. The fact grants no meeting access. |
| Decision | Meeting-scoped title, description, rationale, decision date, and optional responsible vertical or project. Typed supersession preserves historical lineage across meeting and archival boundaries. |
| Meeting task review | Associates a later board meeting with an existing canonical task and records its status at review. |
| Board action item | Canonical task with immutable origin and restricted or published visibility. Publication preserves the task UUID and requires explicit review of its public content and audience. |
| Project milestone | Ordered, manually managed project checkpoint. Typed links connect same-project ordinary or published tasks. Task completion and milestone status are independent. |
| Project progress and outcomes | Authored manual updates and recorded typed results with timestamps and optional evidence. |

Board meeting and task projections follow the
[authorization ADR](adr/0004-board-meeting-authorization.md). The running Google
Doc is linked by authorized meeting records when relevant and remains
unsynchronized.

### Communications

> Ingestion (email / Discord / Slack / transcripts / GitHub) is **deferred**. The model exists
> now, deliberately, so a later pipeline needs no rebuild. No ingestion code is in scope yet.

| Entity | Definition | Key relationships |
|--------|------------|-------------------|
| **CommunicationThread** | A grouped exchange. Fields: subject, source provider. | has many `Communication`. |
| **Communication** | A single message. Fields: direction, `from_ref`, `to_refs` (Person refs), occurred-at, source provider, external id, `body_ref` (pointer or excerpt — full content not required), `visibility` (`participants` \| `team` \| `leadership` \| `org`). | belongs to `CommunicationThread`. Related people / projects / organizations / opportunities / issues via `Link`. `visibility` gates reads, resolved against the authz model (#5). |

### Cross-cutting

| Entity | Definition | Key relationships |
|--------|------------|-------------------|
| **Link** | One polymorphic associative edge: `(source_ref, target_ref, kind, created_by, created_at)`. Expresses every cross-domain "relates to" relationship not covered by a structural FK. Mutable; deletable. | Any entity ↔ any entity. |
| **SourceReference** | One provenance edge: `(target_ref, source_ref, note, created_by, created_at)`. **Append-only — never edited or deleted**, even when the target is archived. Always points backward in time. What the future intelligence layer cites as evidence. | Attached to `Task`, `Issue`, `Decision`, `ResearchFinding`. |
| **Activity** | One entry in the global append-only history: `(actor: Person, verb, subject_ref, occurred_at, payload)`. `payload` carries a small before/after diff for significant changes. **Never deleted; survives archival of its subject.** Not provenance, not notifications — history. | `actor` is a `Person`; `subject_ref` is any entity. Read access-filtered per viewer. |
| **Comment** | A polymorphic remark: `(author: Person, subject_ref, body, created_at)`. Editable and deletable by its author. `@mentions` in `body` resolve to `Person` refs and emit `Activity` rows (`verb: mentioned`). | `author` is a `Person`; `subject_ref` is an `Issue`, `Task`, `Decision`, `Meeting`, or research-module `Project`. Hard-deletable. |
| **Document** | A *reference* to a document living elsewhere (Drive, Notion): `(title, url, kind, added_by, added_at)`. No content storage, no versioning. | Attached to projects / meetings / research / opportunities via `Link`. `archived_at`. |

---

## 3. Relationship rules

**Use a typed foreign key when** the relationship is structural and always present:
`Task → Project`, `Issue → Project`, `Issue → Milestone`, `Issue → parent Issue`,
`Milestone → Project`, `ResearchSource → Project`, `ResearchFinding → Project`,
`ExternalContact → Organization`, `Opportunity → Organization`,
`Communication → CommunicationThread`, `WalletIdentity → Member`,
`TeamMembership → (Member, Team)`, `ProjectMembership → (Member, Project)`,
`Decision → supersedes Decision`.

**Use `Link` when** the relationship is cross-domain and associative — a Decision relating to
several Projects and an Opportunity; a ResearchFinding informing an Issue; a Meeting touching
an Organization; a Communication about a Project. New relationship kinds cost a `kind` value,
not a migration.

**Use `SourceReference` when** the question is "where did this come from?" — a Task created
from a Meeting, a Decision recorded from a Meeting, an Issue derived from a ResearchFinding, a
ResearchFinding drawn from a ResearchSource. Append-only and tamper-evident.

---

## 4. The graph, structurally

```mermaid
erDiagram
    PERSON ||--o| MEMBER : "is a"
    PERSON ||--o| EXTERNALCONTACT : "is a"
    MEMBER ||--o{ WALLETIDENTITY : holds
    MEMBER ||--o{ TEAMMEMBERSHIP : has
    TEAM ||--o{ TEAMMEMBERSHIP : has
    MEMBER ||--o{ PROJECTMEMBERSHIP : has
    PROJECT ||--o{ PROJECTMEMBERSHIP : has
    ORGANIZATION ||--o{ EXTERNALCONTACT : employs
    ORGANIZATION ||--o{ OPPORTUNITY : has

    PROJECT ||--o{ TASK : contains
    PROJECT ||--o{ ISSUE : contains
    PROJECT ||--o{ MILESTONE : contains
    PROJECT ||--o{ LABEL : defines
    PROJECT ||--o{ RESEARCHSOURCE : "contains (research module)"
    PROJECT ||--o{ RESEARCHFINDING : "contains (research module)"
    MILESTONE ||--o{ ISSUE : groups
    ISSUE ||--o{ ISSUE : "parent of"
    ISSUE }o--o{ LABEL : tagged

    COMMUNICATIONTHREAD ||--o{ COMMUNICATION : groups

    MEETING }o--o{ PERSON : attendees
    DECISION }o--o{ PERSON : participants
    DECISION ||--o| DECISION : supersedes
```

```mermaid
flowchart LR
    subgraph associative["Associative edges — the Link table"]
        D[Decision] -. relates to .-> P[Project]
        D -. relates to .-> O[Opportunity]
        RF[ResearchFinding] -. informs .-> P
        RF -. informs .-> ISS[Issue]
        M[Meeting] -. concerns .-> ORG[Organization]
        M -. concerns .-> O
        C[Communication] -. about .-> P
        C -. about .-> O
        DOC[Document] -. attached to .-> P & M & O
    end

    subgraph provenance["Provenance edges — SourceReference (append-only)"]
        M2[Meeting] ==> T2[Task]
        M2 ==> D2[Decision]
        RF2[ResearchFinding] ==> ISS2[Issue]
        RS2[ResearchSource] ==> RF2
    end
```

---

## 5. Lifecycle: archival vs. deletion

| Behavior | Entities | Meaning |
|----------|----------|---------|
| **`archived_at` (soft)** | Project, Milestone, Opportunity, Meeting, ResearchFinding, Organization, Document, Member | Hidden from default views; still queryable, still linkable. Institutional memory is preserved. |
| **Superseded** | Decision | `status = superseded` + a newer Decision via `supersedes`. |
| **Hard delete** | Task, Issue, Comment, Label | Created-in-error cleanup only. |
| **Never deleted or archived** | Activity, SourceReference | They outlive their subjects. This is how BUM stays valuable as members graduate and leadership changes. |

---

## 6. Read-models (no new persistence)

| Surface | Definition |
|---------|------------|
| **My Work** | `Task` (owner = me) ∪ `Issue` (assignee = me), open, access-filtered. |
| **Inbox** | Per-viewer query over `Activity` where the viewer is actor-adjacent (assigned, mentioned, owns the subject) + `Comment` mentions + new assignments. A thin `InboxState (person, activity_ref, read_at)` may be added later if read/unread state matters. |
| **Needs Attention** (leadership dashboard) | Deterministic queries over typed fields — overdue `Task.due_date`; `Milestone.target_date` within N days; a blocked `Issue` exists; `Opportunity.next_follow_up` passed; research deadline near; project with no `Activity` in N days. **No LLM.** |

---

## 7. What the intelligence layer depends on

These relationships must be reliably captured for the optional future intelligence layer to
reason (project risk, research duplication, partnership follow-up gaps, commitment mismatch,
workload concentration):

- `Issue`/`Task` → `assignee`/`owner`, `status`, `due_date`, and `Activity.occurred_at` (staleness).
- `Milestone` → `target_date` and its linked `Issue` set.
- `SourceReference` chains — meeting → decision → task, source → finding → issue.
- `Link` edges between research, issues, opportunities, and organizations (cross-team overlap).
- `Opportunity.next_follow_up` and the `Communication` timeline for that opportunity.
- `Decision.rationale` and its `supersedes` chain.

Every AI-surfaced claim must resolve back to these records as evidence. AI proposes; humans
confirm; only confirmed items become canonical `Task` / `Decision` rows. AI is never a
prerequisite for any of the above.

---

## 8. Deliberately not in this model (yet)

- Global cross-entity tagging / a `Topic` entity — add via `Link` when there's evidence.
- A `Notification` entity — Inbox is a read-model.
- `Task` subtasks / checklists — flat until proven otherwise.
- Communication ingestion mechanics — model only.
- Multiple wallets per member as a *feature* — model allows it; UI is post-V1.
- Document content storage or versioning — BUM references, it does not host.
