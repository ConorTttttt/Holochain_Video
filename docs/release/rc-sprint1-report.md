# RC Sprint 1 consolidation report

Date: 9 November 2026. Decision: **PARTIAL — integration complete, acceptance gates outstanding**.

## Audit and ancestry

Latest fetched main baseline: `6e878c4bdee9786a223d4605ec5292b5f990417c` (PR #19). Connected GitHub audit found 19 PRs: 17 merged and drafts #7/#8 open; 20 remote branches; no standalone open/closed issues before backlog creation. Every active branch except Sprint 7/8 was an ancestor of main. PR descriptions/metadata, reviews, inline threads and discussion comments for #1–19 were queried. No reviews/threads were returned; #9's discussion explicitly replaces bridge-owned tokens with the Rust ownership implementation in #10. Head CI for #7, #8 and #19 was green; main's merge SHA returned no runs. This historical CI does not establish consolidation CI success.

PR #7 head `35c74a3`, PR #8 head `1146382`, merge base with main `789841c`. git merge-base, log, diff, branch ancestry and range-diff distinguished the 13 Sprint 7 commits from main's later fixes and the five Sprint 8 commits from its parent. Duplicate async hash/test/Debug, tus callback and WASM fixes were already represented on main. Both branches were merged with ancestry retained: `815522b` and `32a1c99`. No historical branch was rewritten.

| Area | Baseline / missing change | Consolidated resolution |
| --- | --- | --- |
| Sprints 1–6 | Already merged; later lifecycle/security fixes on main | Preserve main ancestry and implementation |
| Sprint 7 | Review entries/links/governance/UI absent | Integrate immutable findings, independent signer and deny-by-default DNA allowlist |
| Sprint 8 | Viewer absent | Integrate canonical synthetic fixtures, navigation, Home/Explore/details/Watch and responsive UI |
| Duplicate historical repairs | Debug, async fake hashes, tus callback, WASM flags | Keep current main fixes; no stale auth/test replacements |
| Authentication conflicts | Old PR #7 tokens/WebSocket/identity/errors | Preserve main byte-array tokens, renewal, signed identity verification, browser options and sanitized errors |
| CSP conflict | Old viewer script-src omitted signing WASM | Preserve self + wasm-unsafe-eval, pinned App port and no broad unsafe-eval |
| Grants | Setup defaulted to all functions; rotation knew only three old functions | Explicit six-function publisher/inspection scope; --reviewer adds review submission; retain exact-grant audit/revocation safeguards |
| Test storage | Browser upload default could reach user storage | mkdtemp upload home, refuse occupied ingest port; no existing Vite reuse |
| Test drift | Deleted bridge-ownership test still in npm test; mock expected two calls | Remove obsolete script entry; preserve Rust ownership tests; simulator handles reviewer-authority query |
| Test gaps | Signed review happy/negative flows absent | Add signature-verified independent/self/unlisted/rejected-grant browser cases and fail-closed missing-identity checks |
| CI / dependency drift | Eight overlapping workflows and no committed locks | One complete two-job workflow; npm and Cargo locks; separate browser artifact paths |
| Documentation | README stopped at Sprint 5, historical stacked status | Current architecture/dev/testing/roadmap; preserve labelled historical records |

## Validation

Local tools: Node 22.23.4, npm 10.9.9, Rust 1.99.0, FFmpeg 8.0.1, Playwright Chromium. Tests used generated media and synthetic credentials. Existing host ports 5173/4480/4785 were occupied, so network tests ran inside separate unshare -Urn namespaces with only loopback enabled. No existing services were stopped or reused.

| Command | Local result |
| --- | --- |
| npm ci --no-audit --no-fund | PASS; 145 packages |
| npm run demo:vod | PASS; generated MP4, HLS and two ABR renditions |
| npm test | PASS 95 |
| npm run test:fixtures | PASS 1 |
| npm run test:vod | PASS 1 |
| npm run test:creator | PASS 5 |
| npm run test:ingest | PASS 5, temporary storage and isolated network |
| npm run test:catalogue | PASS 24; 1 real-conductor opt-in skipped |
| npm run test:review | PASS 8 |
| npm run test:viewer | PASS 4 |
| npm run build | PASS; existing bundle-size warning |
| npm run test:browser | PASS 31; 1 real-conductor opt-in skipped |
| npm run test:live-ui | PASS 11, mock Rust controller |
| npm run test:upload-ui | PASS 2, temporary quarantine |
| cargo test --offline --manifest-path dna/video_catalogue/Cargo.toml | PASS 4 integrity tests; coordinator/doc tests empty |
| RUSTFLAGS='--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined' cargo build --offline --manifest-path dna/video_catalogue/Cargo.toml --release --target wasm32-unknown-unknown | PASS both zomes |

Initial sandbox runs could not spawn FFprobe or access network; rerunning with appropriate execution permissions resolved that environment restriction. An initial browser run exposed the stale reviewer mock, absent packaged fixture (following blocked FFprobe), and shared artifact directory collisions; these were corrected and the full browser suite passed. No unresolved local test failure remains. Hosted CI is BLOCKED: [run 42666014611](https://github.com/ConorTttttt/Holochain_Video/actions/runs/42666014611) failed before runner assignment for both jobs (runner_id=0, no steps, no logs). One retry failed the same way. The check-run annotations needed for the exact cause cannot be retrieved through the available endpoint allowlist; The owner subsequently confirmed an account billing restriction. See [#31](https://github.com/ConorTttttt/Holochain_Video/issues/31). The complete isolated local alternative is documented in [local-ci.md](local-ci.md), with recorded evidence in [local-ci-validation.md](local-ci-validation.md). Approval of that acceptance process is tracked in #31; local success does not change failed hosted checks, and paid runners are not required by the proposed alternative.

## Security and limitations

Byte-array tokens/renewal, app identity, signed my_agent_key, cell-scoped signatures, native browser WebSocket, scrubbed auth/zome errors, private auth file handling and strict WASM CSP remain. The browser imports no Admin API. Electron main configuration, origin restrictions, MoQ ownership and ingest quarantine implementation remain on main's secure baseline. Review submission input carries no reviewer/publisher/grant flag; DNA enforces independent allowlisted signed author. Empty reviewer list denies all writes. Findings never grant public playback or export. Canonical fixture identity rejects caller-forged playable objects.

No existing conductor, capability grant, authentication file or real upload store was changed. No synthetic DHT metadata was written. No other repository was changed. No publication flag, public media origin, payment, entitlement or offline licence feature was added. Ingest still accepts untrusted bytes into private quarantine; codec probing in local preparation is not production scanning.

DNA integrity entry/link additions and immutable governance properties change the DNA hash/network. All new agents must share the same governance-configured bundle. Existing Sprint 6 proposals do not migrate automatically; operators must approve a new network or design an explicit migration. Default reviewer_agents remains empty.

## Remaining acceptance and backlog

Blocking manual evidence: #20 isolated real two-agent catalogue authority; #21 host-specific Admin origin/grant rotation/recoverable upload cleanup; #22 real reviewer integrity/DHT and DNA migration acceptance. No on-host --apply operation was executed. Exact safe procedures remain in SPRINT-06-SECURITY-CLOSURE.md; reviewer setup adds explicit --reviewer as documented in docs/development.md. Never run those against a public/existing network as synthetic test setup.

Future RC Sprint 2: #23 publishing authority, #24 authorised delivery, #25 real viewer catalogue. Later: #26 commerce, #27 offline licences. Platform/manual release gates: #28 Windows packaging, #29 cross-platform endurance and real MoQ. Provisional viewer design and the existing large JS bundle warning are non-blocking improvements for the development baseline, not production-readiness claims.

Issues #20–29 were created with priority, scope, dependencies and acceptance criteria after rechecking no prior standalone issues. Milestone/label listing and mutation are unavailable through the connected tools; local gh authentication is invalid. The v1.0.0-rc.1 milestone remains proposed, not assigned. Maintainer review and approval of the complete regression acceptance evidence remain required; branch protections are unchanged.

## Review transition

Working branch: [release/rc1-sprint1-consolidation](https://github.com/ConorTttttt/Holochain_Video/tree/release/rc1-sprint1-consolidation). Consolidation [draft PR #30](https://github.com/ConorTttttt/Holochain_Video/pull/30) is available for review. Implementation commit: `2901973`; merges: `815522b`, `32a1c99`. Review the consolidated diff against latest main and require full application/Holochain evidence on the reviewed source through the approved acceptance process. Resolve or explicitly accept manual gates before calling RC Sprint 1 complete. Merge only via the reviewed PR, retaining feature ancestry where practical. Do not independently merge historical PR #7/#8 afterward; maintainers should record that their heads are incorporated and close/supersede only through this transition. They remain open and untouched during consolidation.

## Completion accounting

- Complete: remote PR/branch/discussion audit; latest main baseline; ancestry-preserving Sprint 7/8 integration; security conflict resolution; executable local JavaScript/TypeScript/Rust/WASM/browser/MoQ tests; regression workflow; documentation and actionable release issues; pushed draft PR.
- Blocked: approval of the local CI acceptance alternative (#31), host security evidence (#21), isolated real-agent evidence (#20/#22), independent maintainer review and acceptance. Milestone assignment needs an available authenticated management route. These criteria are not marked complete.
- Deliberately deferred release acceptance: Windows and real cross-platform/endurance/MoQ evidence (#28/#29). Provisional design and bundle-size improvements do not block the development integration.
- Safety: original worktree's untracked package-lock.json and test-results remain intact; no main merge, feature-branch rewrite/closure, real-network metadata write or host mutation occurred.
