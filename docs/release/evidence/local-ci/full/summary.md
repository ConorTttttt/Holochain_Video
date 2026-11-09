# Local CI: PASS

Mode: **full**
Commit: 86625d2480fffb73110b0d9d624747918dfc5a78 · Branch: chore/rc1-local-ci · Dirty: false
Started: 2026-11-09T17:59:53.212Z · Finished: 2026-11-09T18:01:37.513Z
OS: {"platform":"linux","release":"7.0.0-38-generic","arch":"x64"}
Tools: {"node":"v22.23.4","npm":"10.9.9","rust":"rustc 1.99.0 (b940084d7 2026-09-28)","cargo":"cargo 1.99.0 (5f94df478 2026-08-27)","rustTargets":["wasm32-unknown-unknown","x86_64-pc-windows-gnu","x86_64-unknown-linux-gnu"],"ffmpeg":"ffmpeg version 8.0.1-3ubuntu2+esm5 Copyright (c) 2000-2025 the FFmpeg developers","ffprobe":"ffprobe version 8.0.1-3ubuntu2+esm5 Copyright (c) 2007-2025 the FFmpeg developers"}
Source SHA-256: 18e262d19aa2fec0628098594916fc9863faef9a6892c48ca6dc04b1004d7d85

Isolation: {"hostServicePortsAvailable":[5173,4785,4480,65000,65001],"type":"unprivileged-user-network-pid-namespace","network":"net:[4026533522]","interfaces":["lo"],"externalRoutes":0,"temporaryHome":true,"trackedSourceSnapshot":true}

| Command | Result | Counts | Log |
| --- | --- | --- | --- |
| npm ci --offline --ignore-scripts --no-audit --no-fund | PASS (exit 0) | null | [log](logs/dependencies.log) |
| npm run demo:vod | PASS (exit 0) | null | [log](logs/demo-vod.log) |
| npm run test:fixtures | PASS (exit 0) | {"total":1,"passed":1,"failed":0,"skipped":0,"cancelled":0} | [log](logs/test-fixtures.log) |
| npm run test:vod | PASS (exit 0) | {"total":1,"passed":1,"failed":0,"skipped":0,"cancelled":0} | [log](logs/test-vod.log) |
| npm run test:creator | PASS (exit 0) | {"total":5,"passed":5,"failed":0,"skipped":0,"cancelled":0} | [log](logs/test-creator.log) |
| npm run test:ingest | PASS (exit 0) | {"total":5,"passed":5,"failed":0,"skipped":0,"cancelled":0} | [log](logs/test-ingest.log) |
| npm run test:local-ci | PASS (exit 0) | {"total":3,"passed":3,"failed":0,"skipped":0,"cancelled":0} | [log](logs/test-local-ci.log) |
| npm run test | PASS (exit 0) | {"total":95,"passed":95,"failed":0,"skipped":0,"cancelled":0} | [log](logs/test.log) |
| npm run test:catalogue | PASS (exit 0) | {"total":25,"passed":24,"failed":0,"skipped":1,"cancelled":0} | [log](logs/test-catalogue.log) |
| npm run test:review | PASS (exit 0) | {"total":8,"passed":8,"failed":0,"skipped":0,"cancelled":0} | [log](logs/test-review.log) |
| npm run test:viewer | PASS (exit 0) | {"total":4,"passed":4,"failed":0,"skipped":0,"cancelled":0} | [log](logs/test-viewer.log) |
| npm run build | PASS (exit 0) | null | [log](logs/build.log) |
| npm run test:browser -- --reporter=list | PASS (exit 0) | {"passed":31,"failed":0,"skipped":1} | [log](logs/test-browser.log) |
| npm run test:live-ui -- --reporter=list | PASS (exit 0) | {"passed":11,"failed":0,"skipped":0} | [log](logs/test-live-ui.log) |
| npm run test:upload-ui -- --reporter=list | PASS (exit 0) | {"passed":2,"failed":0,"skipped":0} | [log](logs/test-upload-ui.log) |
| cargo test --locked --offline --manifest-path dna/video_catalogue/Cargo.toml | PASS (exit 0) | {"passed":4,"failed":0,"skipped":0} | [log](logs/rust-test.log) |
| cargo build --locked --offline --manifest-path dna/video_catalogue/Cargo.toml --release --target wasm32-unknown-unknown | PASS (exit 0) | null | [log](logs/wasm-build.log) |

## Separate manual acceptance

- Real-conductor catalogue authentication test (tests/catalogue-live.test.mjs)
- Real-conductor browser test (tests/e2e/catalogue-live.spec.mjs)
- Two-agent DHT, host security mutation and platform acceptance require separate authorization.

PASS requires every command in this mode to execute successfully. Quick PASS is not full acceptance. Only the two named opt-in live tests may be excluded; unexpected skips fail the run.
Local evidence does not change GitHub check results or branch protections. Maintainer approval is required for an alternative acceptance process.
