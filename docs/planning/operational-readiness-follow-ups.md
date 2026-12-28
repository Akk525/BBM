# Operational readiness follow-ups

Open items from the [accepted candidate](../operational-readiness-closeout.md). None blocks
synthetic-only hosted QA. Each needs its own approval before work starts.

| # | Item | Today | What would close it | Needed before |
| --- | --- | --- | --- | --- |
| 1 | No test for the wrong project name | Fixed and checked in Chrome. Undoing the fix leaves every test passing. It was a wrong label, never a project the viewer could not read | A rendered test of an open vertical-only task, viewed by someone who cannot create vertical tasks. Also a check that boards only name projects their viewer can read; `final-names.test.ts` in the acceptance evidence does this | The next change to the task board |
| 2 | Nothing detects a wrong audit privilege by itself | A person must run `scripts/deployment-preflight.ts`. Without it, readiness and bootstrap both succeed | Run the preflight as part of deployment, or make bootstrap refuse | Production |
| 3 | Outages fill the log | Every failed request logs a stack trace. A search for wallets, cookies, passwords and a sample name found none | One short line per outage or per interval, still without private data | Production monitoring |
| 4 | Someone who knows a wallet can delay its owner's sign-in | Five attempts a minute are counted before the signature is checked. No access is gained, and existing sessions continue. **Accepted for the pilot** | Count only correctly signed attempts against the wallet, with a separate limit on bad ones | Use beyond the pilot |
| 5 | Denied access requests are never deleted | The 90-day policy is adopted, not built | The [listed requirements](deployment-readiness.md#access-request-retention) | 90 days after the first real denial |

Also open and minor: static files carry no HSTS or policy header, and IPv4 addresses written in
hexadecimal IPv6 form share one limit.

**Acceptance was not independent.** The session that wrote the corrections also performed final
acceptance. It reran the original unmodified probes, added new ones, and undid each fix to test the
tests. Consider a separate reviewer before production.
