# BUM V1 (MVP) Scope Boundary

> Status: **accepted** — resolves [Wayfinder ticket #6](https://github.com/Akk525/BUM/issues/6).
> Related: [domain model](domain-model.md) (#2), [stack ADR](adr/0001-stack.md) (#3),
> SIWE auth flow (#4), authorization model (#5), provenance & activity model (#7).
> This document is the scope contract. Anything not listed **In V1** below is out of V1,
> even if the domain model describes it.

---

## 1. V1 thesis

BUM V1 replaces the Google Doc that a BoilerBlockchain board meeting runs on. The meeting
is planned, run, and minuted inside BUM; its decisions and action items become real,
linked records that follow their owners afterward. Everything else in V1 — auth, the member
directory, shallow projects, the personal home — exists to make that one loop work and to
give it somewhere to live. V1 is deliberately small: one migrated workflow, done well, with
the organizational graph underneath it real enough to grow.

---

## 2. Acceptance bar

V1 is shipped when this has actually happened, once, for real:

> A BoilerBlockchain board meeting is planned, run, and minuted **entirely in BUM** — agenda
> entered beforehand; minutes captured live in the structured-sections editor; every decision
> recorded as a `Decision` row and every action item as a `Task` row, each carrying a
> `SourceReference` back to the `Meeting`; assignees see their action items in **My Work**
> afterward — **and no one opens a Google Doc.**

Not a demo. A real meeting, run by the people whose meeting it is.

---

## 3. First migrated workflow: the board meeting

The one workflow that moves off Google Docs in V1, step by step:

1. **Before** — a leadership/board member creates a `Meeting` (title, type, scheduled-at),
   enters the **agenda**, and adds **attendees** (Members only in V1).
2. **During** — minutes are captured live in the **structured repeatable sections** editor
   (topic → discussed / decision / action) plus the freeform area. Unresolved questions go
   in the `unresolved_questions` list.
3. **Turning talk into records** — from a minutes item, a "**create Task**" or "**create
   Decision**" action produces a real `Task` / `Decision` row and writes a `SourceReference`
   back to this Meeting automatically. A `Decision` requires its `rationale`.
4. **After** — action-item `Task`s appear in each owner's **My Work**. The Meeting, its
   decisions, and its tasks are linked and visible from each other ("Created from: [Meeting]").
   The Meeting is part of the global and per-project **Activity** feed.

This loop must work with **no AI** — it is manual, structured data entry with good ergonomics.

---

## 4. In V1 / Out of V1

### In V1

| Area | What ships |
|------|-----------|
| **Authentication** | Wallet connect + SIWE → server-side session (mechanism per #3, flow per #4). |
| **Access request** | An authenticated wallet with no matching `Member` gets an access-request experience — never silent org access. |
| **Member directory** | Read-only list of Members and their Team memberships, for everyone. |
| **Admin surface (minimal)** | An `administrator` can create/edit `Member` records (name, org permission level), manage `TeamMembership`, and manage `ProjectMembership`. Bare forms — no bulk import, no invite emails. |
| **Projects (shallow)** | Create / edit / archive a `Project` with name, description, `type` (enum, set at creation), `status`, and `ProjectMembership` (`lead` / `contributor` / `viewer`). Enabled-module set is effectively **`tasks` + `activity` + `docs`**, defaulted by `type`; **no module-toggle UI**. Attach `Document` links (URL references). See the project's task list and activity. `type` is captured for the future but drives little UI now. |
| **Tasks** | Flat `Task`s: title, description, `owner` (Person), due date, status. Create from a project or standalone. Hard-deletable. |
| **Meetings** | Full board-meeting workflow of §3: agenda, attendees (Members), structured minutes sections + freeform, `unresolved_questions`. |
| **Decisions** | Standalone `Decision` registry entries: title, description, decided-on, **required `rationale`**, `status`, `participants`. May be created from a Meeting or async. |
| **Provenance (one surface)** | `SourceReference` is created **automatically in exactly one place** — the "turn this minutes item into a Task / Decision" action. Elsewhere users attach a plain `Link`. No general "add source" UI. A Task/Decision detail shows "Created from: [Meeting]" when it has a `SourceReference`. |
| **Activity feed** | Global and per-project append-only `Activity`, shown as a plain reverse-chronological feed. Read access-filtered per viewer. Minimal — but present, because this is the institutional-memory point of the product. |
| **My Work** | Read-model: open `Task`s where `owner = me`, access-filtered. (Becomes `Task ∪ Issue` once the dev workspace lands.) |
| **Personal home** | The **same composition for every member**: My Work, my projects, upcoming meetings I attend, recent activity in my projects. See §5. |
| **Audience** | All active members (~20–40) can authenticate and see the directory, their My Work, and projects they are on. **Write access to Meetings and Decisions is seeded to leadership/board** via the membership data. Rollout is organic — the board adopts BUM for one real meeting, then usage widens. `staging` is for pre-release checks only. |

### Out of V1

Fast-follow and later-phase breakdown is in §7. Not in V1, in short:

- Comments and `@mention`; Inbox read-model; global search; in-app notification surface.
- Leadership "Needs Attention" deterministic dashboard; role-composed home (both need #5).
- Development workspace (`Issue`, board, `Label`), `Milestone`s.
- Research module (`ResearchSource`, `ResearchFinding`).
- Partnerships / CRM: `Organization`, `ExternalContact`, `Opportunity`. V1 meeting attendees
  are Members only.
- Education module.
- Communications ingestion (email / Discord / Slack / transcripts / GitHub) — model only,
  no code.
- The AI / intelligence layer — no provider configured, no AI surfaces (see §8).
- Multiple wallets per member as a feature (the model already allows it).
- Email / external notifications; module-toggle UI; bulk member import; document content
  hosting or versioning.

---

## 5. The role-aware home is only partially satisfied by V1

The map's fog item "Role/membership-aware home & deterministic Needs Attention" is **not**
fully delivered by V1. V1 ships a personal home that is identical in composition for every
member and merely filtered to their own data. The genuinely role-composed home — distinct
sections for a team lead versus leadership — and the deterministic "Needs Attention"
leadership dashboard both depend on the authorization model (#5) and land with it or as its
immediate fast-follow.

---

## 6. What migrates off Google Docs, and when

| Workflow | Phase |
|----------|-------|
| **Board meetings** — minutes, decisions, action items | **V1** |
| Development issue tracking (off GitHub Issues / ad-hoc docs) | Phase 2 |
| Research notes and findings (off scattered docs) | Phase 3 |
| Partnership tracking (off spreadsheets) | Phase 3 |

---

## 7. Deferred capabilities

### Fast-follow — next 1–2 phases, no open architectural question

- **Development workspace** (`Issue`, status workflow, board, `Label`, `Milestone`) — the
  module that follows V1 immediately. Chosen over research because BoilerBlockchain is a
  blockchain dev org, the people building BUM will dogfood their own issue tracking, and
  Issues reuse the most V1 infrastructure (`Project`, `Activity`, and My Work simply becomes
  the `Task ∪ Issue` union).
- Comments + `@mention`.
- Inbox read-model.
- Global search.
- Leadership "Needs Attention" dashboard *(needs #5)*.
- Role-composed home *(needs #5)*.
- In-app notification surface.

### Later phase — needs its own design work or a resolved dependency

- Communications ingestion pipeline (email / Discord / Slack / transcripts / GitHub).
- Education module (schedule, sessions, curriculum planning).
- Partnerships / CRM depth (`Organization`, `ExternalContact`, `Opportunity` pipeline,
  follow-up reminders).
- The AI / intelligence layer (§8).
- Multi-wallet identity as a user-facing feature.
- Email / external notifications.
- Module-toggle UI for projects.

---

## 8. AI-readiness threshold

Per the brief, **AI is strictly optional** and no AI provider is configured server-side until
the data can support it. BUM is ready to *begin experimenting* with AI (experimenting, not
shipping) only when **all three** hold:

1. The meeting → decision → task provenance loop has run for a **full semester of board
   meetings (~12–15)**.
2. The **development workspace is live** with **≥ ~100 issues carrying real status history**.
3. `Activity` has **continuous coverage** across that period.

Concrete test: a candidate insight — "this milestone is at risk", "these two research efforts
overlap", "this partnership has a follow-up gap" — can cite **≥ 3 real records** as evidence.

The first experiment is **offline / eval-only against real data, human-judged**. No AI
surface appears in the product until an experiment clears that bar, and even then AI
**proposes**; humans confirm; only confirmed items become canonical `Task` / `Decision` rows.

---

## 9. Phases, named by outcome

Milestones are created by the per-phase backlog tickets, not here. Named targets:

| Phase | Outcome |
|-------|---------|
| **Phase 1 — The board runs on BUM** | V1. §2 acceptance bar met. |
| **Phase 2 — The dev team runs on BUM** | Development workspace live; the BUM contributors track their own work in BUM; My Work is `Task ∪ Issue`. |
| **Phase 3 — Research & partnerships on BUM** | Research module and CRM depth live; research findings reused by reference; opportunities tracked with follow-ups. |
| **Intelligence layer** | Gated on §8. Evidence-based, human-in-the-loop, fully optional. |
