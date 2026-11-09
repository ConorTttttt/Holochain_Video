# Local CI validation — 9 November 2026

**PASS: full local automated CI and quick mode validated.** This supplies reviewable evidence for the proposed acceptance alternative; it does not declare GitHub-hosted checks green or approve a branch-protection bypass.

Tested implementation commit: `86625d2480fffb73110b0d9d624747918dfc5a78`, branch `chore/rc1-local-ci`, clean working tree. Subsequent evidence commits contain documentation/reports only.

- [Full report](evidence/local-ci/full/summary.md), [machine JSON](evidence/local-ci/full/report.json), and complete synthetic [command logs](evidence/local-ci/full/logs).
- [Quick report](evidence/local-ci/quick/summary.md) and [machine JSON](evidence/local-ci/quick/report.json).
- [Deliberate failing-test report](evidence/local-ci/deliberate-failure/summary.md) and [JSON](evidence/local-ci/deliberate-failure/report.json).
- [Isolation-denied report](evidence/local-ci/isolation-denied/summary.md) and [JSON](evidence/local-ci/isolation-denied/report.json).
- [Host safety verification](evidence/local-ci/host-safety.json).

Full run `2026-11-09T17-59-53-212Z-1167687` completed in about 104 seconds. All 17 required stages ran and passed: offline locked dependency installation, fixture generation, fixture/VOD packaging/creator/ingest checks, three runner tests, 95 application unit tests, 24 catalogue tests, 8 reviewer tests, 4 viewer tests, TypeScript/Vite build, 31 browser tests, 11 mock MoQ tests, 2 upload browser tests, 4 Rust tests and both release WASM zomes. The only skipped tests were the two existing explicitly separate real-conductor opt-ins (one Node, one browser). No required automated test was skipped. The existing Vite bundle-size warning remains non-blocking.

Quick run `2026-11-09T18-01-30-820Z-1187072` passed all 7 stages on the same clean implementation commit. It is explicitly labelled development feedback rather than full acceptance.

Failure detection was exercised by temporarily appending one synthetic failing test to the runner self-test file, running the real quick pipeline and restoring the file in a finally block. The test command returned nonzero, the report showed one failed test and overall FAIL, and later checks still executed. Synthetic CATALOGUE_LIVE_AUTH and CATALOGUE_LIVE_SUBMIT environment values were supplied to this verification: the clean worker environment stripped them and the real-conductor test remained excluded. This verification used the initial implementation with the same assessment policy; final self-tests also cover nonzero exits, absent counts, unexpected skips/cancellations and timeouts.

A temporary unshare stub simulated namespace denial. The command exited nonzero, emitted a FAIL report with zero steps and complete=false, and started no tests. There is no host-network fallback.

The first full run also correctly failed WASM compilation because the separately pinned Rust 1.99.0 toolchain lacked wasm32-unknown-unknown, despite the default Rust toolchain already having it. Explicit preparation installed that target; the complete rerun above passed. The runner does not download toolchains or contact external networks during tests.

Before and after validation, metadata-only checks covered 61 existing quarantine/auth file and directory entries: mode, size, modification and change timestamps were unchanged. The seven checked host service listeners retained identical process identities. No file contents were read for this comparison. Network namespace proof records distinct namespaces, loopback as the sole interface, no external routes and availability of development/conductor ports inside the namespace despite live host listeners. No conductor, grant, existing upload, authentication file or service was modified/stopped. Only the missing Rust build target was installed as explicit preparation.

Original report directories, complete logs and any browser artifacts remain under `test-results/local-ci/` in the local-CI worktree. JSON records source/lockfile hashes, command exit codes, timestamps and exact tool versions. Full logs reviewed for publication contain synthetic test output, not real authentication material. Evidence is tied to the tested source; rerun after code changes.

Issue #31 remains open for maintainer approval of this alternative. Hosted CI remains billing-blocked. No repository visibility, branch protection, billing setting or merge state was changed. Separate real-agent, reviewer/migration, host security and platform gates remain in #20–22 and #28–29.
