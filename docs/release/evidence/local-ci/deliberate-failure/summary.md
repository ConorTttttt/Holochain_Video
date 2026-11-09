# Local CI: FAIL

Mode: **quick** (not full release acceptance)
Commit: 9d752df17996d3238c8d06e39552d9eb3e01cced · Branch: chore/rc1-local-ci · Dirty: true
Started: 2026-11-09T17:57:04.821Z · Finished: 2026-11-09T17:57:14.069Z
OS: {"platform":"linux","release":"7.0.0-38-generic","arch":"x64"}
Tools: {"node":"v22.23.4","npm":"10.9.9","rust":"rustc 1.99.0 (b940084d7 2026-09-28)","cargo":"cargo 1.99.0 (5f94df478 2026-08-27)","ffmpeg":"ffmpeg version 8.0.1-3ubuntu2+esm5 Copyright (c) 2000-2025 the FFmpeg developers","ffprobe":"ffprobe version 8.0.1-3ubuntu2+esm5 Copyright (c) 2007-2025 the FFmpeg developers"}
Source SHA-256: 1764e5b0411904147d6cb147d8858516a8d6f7ae9df5e280d4c39c95f6b9e537

Isolation: {"hostServicePortsAvailable":[5173,4785,4480,65000,65001],"type":"unprivileged-user-network-pid-namespace","network":"net:[4026533522]","interfaces":["lo"],"externalRoutes":0,"temporaryHome":true,"trackedSourceSnapshot":true}

| Command | Result | Counts | Log |
| --- | --- | --- | --- |
| npm ci --offline --ignore-scripts --no-audit --no-fund | PASS (exit 0) | null | retained in local run directory |
| npm run test:local-ci | FAIL (exit 1) | {"total":4,"passed":3,"failed":1,"skipped":0,"cancelled":0} | retained in local run directory |
| npm run test | PASS (exit 0) | {"total":95,"passed":95,"failed":0,"skipped":0,"cancelled":0} | retained in local run directory |
| npm run test:catalogue | PASS (exit 0) | {"total":25,"passed":24,"failed":0,"skipped":1,"cancelled":0} | retained in local run directory |
| npm run test:review | PASS (exit 0) | {"total":8,"passed":8,"failed":0,"skipped":0,"cancelled":0} | retained in local run directory |
| npm run test:viewer | PASS (exit 0) | {"total":4,"passed":4,"failed":0,"skipped":0,"cancelled":0} | retained in local run directory |
| npm run build | PASS (exit 0) | null | retained in local run directory |

Failure: Isolation or worker failed; no required checks may be inferred as passed. See isolation.log.

## Separate manual acceptance

- Real-conductor catalogue authentication test (tests/catalogue-live.test.mjs)
- Real-conductor browser test (tests/e2e/catalogue-live.spec.mjs)
- Two-agent DHT, host security mutation and platform acceptance require separate authorization.

PASS requires every command in this mode to execute successfully. Quick PASS is not full acceptance. Only the two named opt-in live tests may be excluded; unexpected skips fail the run.
Local evidence does not change GitHub check results or branch protections. Maintainer approval is required for an alternative acceptance process.
