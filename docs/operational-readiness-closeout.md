# Operational readiness closeout

Closed 2026-12-28. **Accepted for synthetic-only hosted QA, with documented non-blocking limitations.**
Not merged, pushed or deployed. Not accepted for real people or data.

| | |
| --- | --- |
| Accepted code | `1a6ec774613bfb66df0c260264a6fd6698c324bb` |
| Branch tip at acceptance | `6cf7397ffac385da1074c54e64b366e77e4b62b2` |
| Branch | `feat/operational-readiness` |
| `main`, unchanged | `ac6819937dbb023d92cbd73c025f67d2c02d034d` |

**Reviewer:** the same session that implemented the corrections, not a separate one.

**After acceptance,** only documents and one operator script were added:
`scripts/deployment-preflight.ts`. The application does not import it. No application code, test, schema
or dependency changed, so acceptance was not repeated.

- [What was built and verified](prelaunch-report.md)
- [Follow-ups](planning/operational-readiness-follow-ups.md)
- [Deployment plan](planning/deployment-readiness.md) and [Railway QA checklist](planning/railway-qa-checklist.md)

## Baseline promotion

**Prepared, not run.** Do not start until the project lead confirms that the CS348 Stage 3 recording is
complete, because its guide cites exact lines at `ac68199`. Steps 2, 4 and 5 each need approval.

Run these in `/Users/aditya/Projects/BUM`, one step at a time. Stop if any line fails.

**1. Check. Changes nothing except fetching.**

```sh
git fetch origin
test "$(git branch --show-current)" = main
test "$(git rev-parse main)" = ac6819937dbb023d92cbd73c025f67d2c02d034d
test "$(git rev-parse origin/main)" = ac6819937dbb023d92cbd73c025f67d2c02d034d
git diff --quiet && git diff --cached --quiet
git merge-base --is-ancestor main feat/operational-readiness
# Only documents and the preflight script may differ from the accepted code:
git diff --name-only 1a6ec77 feat/operational-readiness
git diff --quiet 1a6ec77 feat/operational-readiness -- app db lib tests middleware.ts next.config.ts package.json pnpm-lock.yaml
```

The untracked CS348 files stay where they are. The branch contains none of those paths.
Also confirm on Railway that the coursework service is still not connected to GitHub.

**2. Mark the coursework version. Local only.**

```sh
git tag -a cs348-stage3 ac6819937dbb023d92cbd73c025f67d2c02d034d -m "CS348 Stage 3 submission baseline"
```

**3. Move `main` forward. No merge commit, history unchanged.**

```sh
git merge --ff-only feat/operational-readiness
test "$(git rev-parse main)" = "$(git rev-parse feat/operational-readiness)"
```

To undo before pushing: `git reset --keep ac6819937dbb023d92cbd73c025f67d2c02d034d`.

**4. Push `main`,** then the tag if wanted.

```sh
git push origin main
git push origin cs348-stage3
# Wait a few seconds for the run to appear.
gh run watch "$(gh run list --commit "$(git rev-parse main)" --limit 1 --json databaseId --jq '.[0].databaseId')" --exit-status
```

This runs CI: typecheck, lint, migrations, routine tests and build. It deploys nothing.
**If CI fails, deploy nothing.** Correct it with a new commit, or undo with
`git revert --no-edit ac68199..main` and push. Never force-push.

**5. Afterwards.** Record the new baseline in [status](planning/status.md). `develop` stays at `14cd018` unless
separately approved. Every environment now needs `APP_ORIGIN`. No migration is needed.
