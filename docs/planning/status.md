# Capability status

Updated 2026-12-28 on `feat/operational-readiness`. The [MVP](mvp.md) is the V1 scope contract,
[AGENTS.md](../../AGENTS.md) holds the roadmap, and this page records where each capability stands.
Operational readiness is [closed](../operational-readiness-closeout.md) and not yet on `main`.

- **Implemented:** the code exists.
- **Verified:** implemented, and checked by automated tests, with browser checks where a report
  records them. All evidence so far uses synthetic data.
- **Operationally proven:** used successfully for real club work, with a dated record.
- **Deferred:** not built.

**Nothing is operationally proven yet.** No real board meeting has been run in the workspace.

| Capability | Status | Evidence or gap |
| --- | --- | --- |
| Wallet sign-in, sessions, logout | Verified | Automated with real signatures from throwaway keys. A real wallet in a browser is **not run**: [plan](wallet-verification.md) |
| Access requests and approval | Verified | [Operational readiness](../operational-readiness.md) |
| Organization permission changes | Verified | [ADR 0005](adr/0005-permission-administration.md) |
| Vertical access and roles | Verified | Slice 01, UI overhaul Phase 1 |
| People, positions, lifecycle, archival | Verified | [Slice 05](../slice05-member-progression.md) |
| Cross-vertical projects and canonical tasks | Verified | [Slice 01](../slice01-cross-vertical-projects.md) |
| Organizations, contacts and deals (CRM) | Verified | [Slice 02](../slice02-project-crm.md) for project links |
| Milestones, progress updates, outcomes | Verified | [Slice 03](../slice03-project-execution.md) |
| Board meetings, decisions, action items | Verified | [Slice 04](../slice04-board-meetings.md). Real use is **not run**: [pilot](board-meeting-pilot.md) |
| Home, My Work and Calendar task coverage | Verified | [Operational readiness](../operational-readiness.md) |
| Navigation, ⌘K search, People | Verified | [UI overhaul Phase 1](../ui-overhaul-phase1.md) |
| UI overhaul Phases 2–6 | Deferred | Phase 2 (CRM) is next |
| Durable, backed-up environment for real records | Deferred | Blocks the pilot. [Plan](deployment-readiness.md): Railway for temporary QA only; the production host is undecided |
| Wallet sign-in behind an HTTPS proxy | Verified | Synthetic signatures against a production build: [ADR 0006](adr/0006-canonical-public-origin.md). No real host or wallet yet |
| First administrator command | Verified | [ADR 0007](adr/0007-prelaunch-operations.md). Not used on a real system |
| Recovery from a database outage | Verified | Local simulated outage: [Pre-launch report](../prelaunch-report.md). Not on a real host |
| Security headers, health checks, expired sign-in cleanup | Verified | [Pre-launch report](../prelaunch-report.md) |
| Account restoration, multiple wallets per member | Deferred | No interface |
| Hackathons and events participation (roadmap 5) | Deferred | |
| Sponsorship commitments (6) | Deferred | |
| Saved views, activity history, import/export, reminders (7) | Deferred | Name search shipped with ⌘K |
| Handovers and operational reliability (8) | Deferred | |
| Deterministic intelligence (9), MCP (10–11), alumni profiles (12) | Deferred | |
| Development issue tracker, research module, communications ingestion | Deferred | In the conceptual model, not on the current roadmap |
