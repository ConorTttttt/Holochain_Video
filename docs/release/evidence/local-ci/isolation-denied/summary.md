# Local CI: FAIL

Mode: **quick** (not full release acceptance)
Commit: 9d752df17996d3238c8d06e39552d9eb3e01cced · Branch: chore/rc1-local-ci · Dirty: true
Started: 2026-11-09T17:57:39.364Z · Finished: 2026-11-09T17:57:39.472Z
OS: {"platform":"linux","release":"7.0.0-38-generic","arch":"x64"}
Tools: {"node":"v22.23.4"}
Source SHA-256: f2fc9b5c216621be238dd9c3b087c4edec610b9cacc9e89fb62eecb90b9a07d6

Isolation: "NOT ESTABLISHED"

| Command | Result | Counts | Log |
| --- | --- | --- | --- |

Failure: Isolation or worker failed; no required checks may be inferred as passed. See isolation.log.

## Separate manual acceptance

- Real-conductor catalogue authentication test (tests/catalogue-live.test.mjs)
- Real-conductor browser test (tests/e2e/catalogue-live.spec.mjs)
- Two-agent DHT, host security mutation and platform acceptance require separate authorization.

PASS requires every command in this mode to execute successfully. Quick PASS is not full acceptance. Only the two named opt-in live tests may be excluded; unexpected skips fail the run.
Local evidence does not change GitHub check results or branch protections. Maintainer approval is required for an alternative acceptance process.
