# BoilerBlockchain Workspace

## Product and roadmap

BoilerBlockchain Workspace is an ontology-driven operational CRM and institutional memory system for a student organization. The V1 goal is to plan, run, and minute a real board meeting in the workspace, with traceable decisions and action items in My Work. Slice 01 established cross-vertical projects and canonical tasks. Slice 02 added typed project–CRM relationships.

1. Complete core CRM functionality.
2. Project execution, milestones, progress updates, and outcomes.
3. Board meetings, decisions, and canonical action items.
4. Member progression and historical leadership roles.
5. Hackathons and event participation.
6. Sponsorship commitments and relationship follow-ups.
7. Search, saved views, activity history, import/export, and reminders.
8. Leadership handovers and operational reliability.
9. Deterministic organizational intelligence.
10. Read-only MCP server.
11. Controlled, authorized, and audited MCP mutations.
12. Alumni professional profiles and employer relationships.

Implement only the approved slice. Follow the [domain model](docs/planning/domain-model.md), [MVP](docs/planning/mvp.md), ADRs, and accepted [Slice 01](docs/slice01-cross-vertical-projects.md) and [Slice 02](docs/slice02-project-crm.md) reports. Raise discrepancies between planning documents and shipped behavior. Leave the running Google Doc untouched and unsynchronized. Use BoilerBlockchain Workspace on public-facing product surfaces and keep the internal codename in internal contexts.

## Canonical records and authorization

- PostgreSQL is canonical. Verticals are permanent functional units represented by `team`. `project.team_id` is the one lead vertical, `project_team` records lead and collaborating verticals, and `project_membership` is the explicit individual project grant.
- `project_task` is the single task record across projects, boards, meetings, and My Work. A project-linked task retains a responsible participating vertical and can be assigned to an eligible active project Lead or Contributor regardless of vertical membership. Preserve team-only assignment rules.
- Use canonical meeting, decision, organization, and opportunity records. Model typed relationships and provenance with explicit keys, foreign keys, uniqueness, and documented lifecycle rules. Preserve IDs, records, timestamps, and supported legacy states during upgrades.
- Restrict board meetings to administrators, leadership and authorized Operations members. Active Operations leads may manage board meeting records. Board action creation and publication require separate capabilities and existing task authority. Attendance grants no meeting access. Require board task publication before milestone association. Apply independent authorization to provenance and related records. Confidential meeting content must never leak through linked tasks, decisions, search results, counts, audit data, selectors, or other records.
- Wallet identity is independent of membership lifecycle. SIWE verifies identity. Organizational titles and historical appointments are distinct from effective software permissions. Resolve effective authorization server-side through the shared policies and guards.
- Participation and links grant no implied access. Authorize both ends of cross-domain reads and writes. Filter inaccessible rows, counts, choices, and provenance before returning data. Recheck mutation authority in the transaction and preserve project-first locking.

## Services and interface

- Use shared domain services in `lib/workspace/`, `lib/tasks/`, and existing related modules. Keep route and server-action adapters thin. Prefer domain-specific modules where they fit and reuse existing business rules.
- Use `recordWorkspaceActivity` and commit the audit with the mutation. Record actor, time, canonical IDs, and constrained changes. Keep private meeting text, CRM notes, personal information, and wallet data out of audit payloads.
- Reuse shared components, IBM Plex, semantic theme tokens, Radix forms and dialogs, and the existing responsive workspace layout. Verify light and dark themes, keyboard behavior and focus, mobile overflow, and permission-scoped states.

## Worktree and integration rules

- Use the assigned worktree, Git branch, database profile, and ports from the [local worktree guide](docs/local-worktrees.md). Use synthetic data and guarded disposable test databases. Use local or existing free tooling.
- Before feature work, list expected changes to shared schema modules and exports, authorization policies, task and project services, shared workspace services, navigation and shared UI, global CSS and tokens, and migration journal and snapshots. Report cross-branch dependencies immediately with affected files, dependency direction, and proposed landing order.
- Codex owns final migration `0011`. Claude may use provisional migration metadata inside its isolated environment. Integrate Slice 03 first, then reconcile Slice 04 with the accepted schema and generate final `0012` from the resulting `0011` snapshot. Preserve accepted migrations, the compatibility trigger, and handwritten constraints. Verify fresh replay, populated upgrades, journal ordering, snapshot ancestry, and schema drift.
- Run typecheck, lint, the relevant tests, build, and migration checks when applicable. Report actual results and verification gaps. Independent feature checks are required. Acceptance also requires verification against the combined application.
- Agents may create scoped local commits on their assigned feature branches after verification. Merges, pushes, changes to another agent’s worktree, and deployments require explicit approval. Never rewrite accepted shared history. Shared database changes, destructive operations outside the dedicated disposable workflow, and paid services require explicit approval.
