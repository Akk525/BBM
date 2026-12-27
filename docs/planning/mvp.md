# BoilerBlockchain Workspace V1 scope

> Status: **accepted** — resolves [Wayfinder ticket #6](https://github.com/Akk525/BUM/issues/6).
> Related: [domain model](domain-model.md) (#2), [stack ADR](adr/0001-stack.md) (#3),
> SIWE auth flow (#4), authorization model (#5), provenance & activity model (#7).
> This document is the scope contract. Anything not listed **In V1** below is out of V1,
> even if the domain model describes it.
>
> **Updated 2026-12-27.** This remains the V1 acceptance bar. Work beyond V1 has since shipped, and
> [AGENTS.md](../../AGENTS.md) holds the current roadmap order. See [status](status.md) for what is
> implemented, verified, operationally proven or deferred. The §2 bar has **not** been met yet: no
> real board meeting has been run. Use the [pilot checklist](board-meeting-pilot.md).

---

## 1. V1 thesis

BoilerBlockchain Workspace V1 supports planning, running, and recording a real
BoilerBlockchain board meeting. The organization keeps its running Google Doc
intact and unsynchronized. Authorized meeting records can link to that document
or a specific minutes section.

## 2. Acceptance

An authorized board manager prepares an agenda, records member attendance and
a summary, captures decisions with rationale, and records canonical action items.
A later meeting can review those same tasks and find historical decisions.
Assignees see work in My Work according to project or vertical permissions and
the board task visibility policy. The existing minutes document remains
available under its own access controls.

## 3. Board meeting workflow

1. An administrator, leadership member, or Operations lead creates or edits the
   meeting and adds authorized minutes links.
2. The manager records member attendance and notes. Attendance grants no access.
3. The manager records decisions and links independently authorized context.
   A change of direction creates a superseding decision with its own rationale.
4. An administrator or leadership member with existing task authority records
   canonical action items. They begin restricted. Explicitly reviewed publication
   makes the task content available to the ordinary audience and preserves
   confidential meeting provenance.
5. Subsequent meetings review the same canonical tasks. Published action items
   may be linked to project milestones.

Read the [authorization ADR](adr/0004-board-meeting-authorization.md) for the
board reader and writer rules.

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
| **Meetings** | Agenda, member attendance, summary, authorized external minutes links, and action-item reviews. |
| **Decisions** | Meeting-scoped decision register with rationale and typed supersession. |
| **Provenance (one surface)** | Canonical decision and task origin IDs are protected by meeting authorization. Later meetings can link a review to the same task. |
| **Activity feed** | Global and per-project append-only `Activity`, shown as a plain reverse-chronological feed. Read access-filtered per viewer. Minimal — but present, because this is the institutional-memory point of the product. |
| **My Work** | Read-model: open `Task`s where `owner = me`, access-filtered. (`Issue` is not on the current roadmap.) |
| **Personal home** | The **same composition for every member**: My Work, my projects, upcoming meetings I am authorized to read, recent activity in my projects. See §5. |
| **Audience** | All active members (~20–40) can authenticate and see the directory, their My Work, and projects they are on. **Board meeting management** is granted to administrators, leadership and active Operations leads. Rollout is organic — the board adopts BUM for one real meeting, then usage widens. `staging` is for pre-release checks only. |

### Out of V1

Fast-follow and later-phase breakdown is in §7. Not in V1, in short:

- Comments and `@mention`; Inbox read-model; global search; in-app notification surface.
- Leadership "Needs Attention" deterministic dashboard; role-composed home (both need #5).
- Development workspace (`Issue`, board, `Label`). Not on the current roadmap.
- `Milestone`s. *Shipped since, in Slice 03, on projects and canonical tasks.*
- Research module (`ResearchSource`, `ResearchFinding`).
- Partnerships / CRM: `Organization`, `ExternalContact`, `Opportunity`. *Shipped since, with
  project links in Slice 02.* Meeting attendees are still Members only.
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

## 6. Workspace and existing documents

| Workflow | Phase |
|----------|-------|
| **Board meeting operation** and traceable decisions and tasks | **V1**. Existing minutes stay in the running Google Doc and may be linked. |
| Development issue tracking (off GitHub Issues / ad-hoc docs) | Phase 2 |
| Research notes and findings (off scattered docs) | Phase 3 |
| Partnership tracking (off spreadsheets) | Phase 3 |

---

## 7. Deferred capabilities

> Historical planning order, kept for its reasoning. AGENTS.md replaces it. CRM, milestones and ⌘K
> name search have shipped. The development workspace is no longer the next module.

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

These are the original outcome names. AGENTS.md now sets the order: Phase 2 below is not scheduled,
and the CRM part of Phase 3 has shipped. "Phase" here is unrelated to the UI overhaul phases.

| Phase | Outcome |
|-------|---------|
| **Phase 1 — The board runs on BUM** | V1. §2 acceptance bar met. |
| **Phase 2 — The dev team runs on BUM** | Development workspace live; the BUM contributors track their own work in BUM; My Work is `Task ∪ Issue`. |
| **Phase 3 — Research & partnerships on BUM** | Research module and CRM depth live; research findings reused by reference; opportunities tracked with follow-ups. |
| **Intelligence layer** | Gated on §8. Evidence-based, human-in-the-loop, fully optional. |
