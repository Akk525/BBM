# Cycle 01 · Acceptance closure

Claude independently reviewed `3644cf413174780128f0227d2a9be87b09b0ee9a` and
reported acceptance with non-blocking limitations. The independent run passed
195 existing regressions and 42 new checks, for 237 total. It covered 22
confidentiality surfaces across four lifecycle stages, 41 direct SQL integrity
rejections, seven browser personas, queued and repeated races, fresh replay and
populated upgrades. The evidence remains in the detached acceptance worktree.
[Independent acceptance report](../../BUM-acceptance-cycle-01/acceptance/ACCEPTANCE-REPORT.md)

## Findings and disposition

| Finding | Disposition |
| --- | --- |
| F1 · Task identifier timing | Confirmed at reviewed HEAD. An inaccessible task status request waited behind a project row lock where an unknown UUID returned immediately. The canonical edit and locked task entry points now filter inaccessible rows without taking row locks. Publication additionally checks its preliminary capability. Review and decision commands screen access before locking their related records. Existing project → member → task → meeting lock ordering and transactional revalidation remain. The deterministic regression holds the project lock for hidden and unknown inputs across task status, save, archive, and review, then observes an authorized write queued on the same resource. |
| F2 · Historical decision date | Confirmed. Legacy null dates remain null after ordinary service and form-shaped corrections. The read model shows unknown dates explicitly. New decisions record supplied dates only. A correction can set a date or explicitly clear it under existing meeting authority. Decision IDs and lineage remain stable. |
| F3 · Publication after meeting archival | Confirmed lifecycle rule. The origin must remain active for publication. An authorized meeting manager who can see an affected action item sees an explanation in the archived meeting. The rule leaves tasks and assignments intact. |
| F4 · Archived task origin view | Accepted presentation limit. Recorded carryovers retain archived task history, while the origin view lists active action items. |
| F5 · Dependency inference | Accepted residual. A failed vertical removal can reveal that some dependency exists. Hidden active and archived dependencies return the same generic error without identifying the dependency. |
| F6 · Archived project milestones | Accepted presentation limit. Archived projects retain stored milestone associations and exclude those tasks from the active projection. |
| F7 · Board filters | The meeting-type control now uses the board-reader check. The action visibility control already used that check at reviewed HEAD. The maintained test checks both paths for board and non-board personas. |
| F8 and F9 · Documentation | Removed the duplicate integration profile row and linked ADR 0003 to the portions superseded by ADR 0004. |
| F10 · Verification chronology | Clarified that the integration screenshots predate the final database-only constraint correction, which is part of implementation commit `3de9746`. Claude independently verified browser behavior on the final schema at `3644cf4`. |

The F1 test demonstrates rejection without waiting for the protected project in
the reproduced scenario. It does not establish constant-time behavior. Query
planning, connection-pool contention, server load, and access changing between
the unlocked and locked steps can affect timing. The benchmark at reviewed HEAD
was an existence signal under contention and exposed no task content.
[Follow-up backlog](planning/cycle01-follow-ups.md)

## Maintained independent coverage

All 42 of Claude's independently authored test cases are maintained in
`tests/acceptance/`. The original authorization, SQL, publication, revocation,
concurrency, confidentiality, and migration assertions remain. Two observational
cases in A5 now assert the intended post-fix behavior while retaining the
reviewer's original evidence separately. Evidence file writes were removed.
Optional `ACC_VERBOSE=1` prints synthetic stress and sweep summaries. The
existing lineage fixture now supplies the date it already asserted.

- **Routine, 31 imported cases.** A0 fixture, A1 authorization and publication, A2
  direct SQL, A3 queued concurrency, A5 history and timing, and A6 populated
  upgrades and catalog verification.
- **Extended, 11 imported cases.** A3 repeated adversarial pairs and A4
  multi-persona confidentiality sweep.
- **Three additional closure cases.** Explicit new and corrected decision date
  behavior, real server-action adapter rejection with a mocked authenticated
  request context, and permission-scoped filter controls. The adapter test uses
  the real service and disposable database, compares unknown and restricted
  task responses, and checks the junction and activity tables. An ordinary task
  supplies a positive control.

The local browser driver from independent acceptance remains with the original
evidence. The closure wire check can be repeated on the guarded integration dev
app with separate synthetic administrator and contributor sessions. In the
administrator browser, prepare a milestone link for an ordinary task and
intercept its POST before transmission. Replay that same Server Action envelope
under each session, substituting first a restricted task UUID and then an
unknown UUID. Compare the returned action errors within each role. Verify the
milestone junction and project association audit remain empty. The routine
adapter test and the separately maintained service and database tests reproduce
the authorization and persistence assertions without Chrome.

## Commands and verification

Run from a guarded feature or integration worktree with its own provisioned
test database. Run these test commands sequentially on that database.

```sh
pnpm worktree test
WORKSPACE_EXTENDED_ACCEPTANCE=1 ACC_ITER=100 pnpm worktree test .acceptance.ts
pnpm typecheck
pnpm lint
pnpm worktree build
pnpm worktree replay
pnpm worktree generate --name acceptance_closure_drift
git diff --check
```

For just the populated upgrade checks, run
`pnpm worktree test tests/acceptance/a6-migrations.test.ts tests/project-crm-migrations.test.ts tests/board-meetings-migrations.test.ts`.
The routine suite already executes these files.

### Actual results

| Check | Result |
| --- | --- |
| Routine suite | 229 tests passed in 41 files. It includes all 195 existing regressions and the populated upgrade tests. |
| Extended suite | 11 tests passed in 2 files, including 100 repeats for each of eight race scenarios and the complete 22-surface sweep. |
| Typecheck, lint and Git diff checks | Passed. |
| Guarded production build | Passed with the existing nonfatal ox/viem dynamic dependency warning. |
| Fresh replay and migration drift | Replayed 13 migrations into 31 application tables, verified applied SQL hashes and journal ordering, and generated no drift. Accepted SQL, snapshots and journal through 0012 are byte-for-byte unchanged. |
| Populated upgrade | Passed the independent 0010 → 0011 → 0012 upgrade and both maintained historical replay suites. |
| Chrome on guarded dev | Four authenticated HTTP Server Action POSTs rejected. Contributor and administrator each sent the restricted UUID and an unknown UUID. Stored junction and association audit rows remained absent. The legacy decision still had null date after a form correction. The archive explanation and board filter controls rendered under the expected permissions. |
| Protected refs and files | Original feature tips, `develop`, the detached acceptance HEAD, collected evidence and Stage 2 artifacts matched the preflight checks. |

## Deferred verification

- Wallet sign-in in a browser using SIWE.
- Browser verification against a running production build.
- Screen-reader testing.
- Cross-browser testing beyond local Chrome.

## Baseline promotion procedure

1. Ask Claude to review this closure's exact branch tip, focusing on F1 and F2,
   the forged Server Action cases, test attribution, and preserved migration
   bytes.
2. After independent sign-off and explicit promotion approval, verify the
   protected branch tips and the signed-off commit again. Fast-forward
   `develop` to the reviewed integration tip with `git merge --ff-only integration/cycle-01`
   if the histories still permit it. Reassess if `develop` has moved.
3. Rerun the guarded routine and extended checks on the promoted baseline and
   retain the migration hash and acceptance evidence with the review. Remote
   publication or deployment requires its own approval.

## Verified closure commit

`fbffb7f7d171ef17d8a843403c4e161d2abdb055` contains the verified closure changes and permanent test suites.
The branch tip adds this report in a documentation-only commit.
