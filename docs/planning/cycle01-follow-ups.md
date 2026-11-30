# Cycle 01 follow-up backlog

The [acceptance closure](../cycle01-acceptance-closure.md) records the completed
corrections and verification. These items remain open for later prioritization.

| Acceptance finding | Accepted behavior and follow-up |
| --- | --- |
| F3 · Archived meeting publication | Restricted items from an archived board meeting remain restricted. A future lifecycle review may consider a visible reminder before meeting archival. |
| F4 · Origin meeting history | Archived tasks leave the origin meeting's active Action items list. Recorded carryover reviews retain the task and status at review. Consider a separate authorized origin-history view for archived tasks with no review. |
| F5 · Vertical removal | A generic failure preserves the responsible-vertical FK. A project lead can still infer some dependency from a failed removal versus a successful one. Review only alongside a revised removal workflow with the same integrity rules. |
| F6 · Archived project milestone display | The database keeps milestone task links after archival. The archived project's execution view uses the active-task projection. Consider a separately authorized historical task view. |
| F1 · Timing residual | The lock regression covers the reported protected-project scenario. Query cost, pool scheduling, a grant changing while a request is in flight, and other contention can still change timing. Evaluate any newly observed signal with a controlled test. |
