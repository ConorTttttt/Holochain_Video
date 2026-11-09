# RC Sprint 1 — real Holochain authority acceptance

Status: **PARTIAL**. Ordinary local CI: **17/17 PASS**. Genuine real-agent matrix: **53 PASS, 1 FAIL, 0 skipped** on three disposable Holochain 0.7.0 conductors. The case-by-case [acceptance summary](evidence/holochain-authority/acceptance-summary.md) and [JSON](evidence/holochain-authority/acceptance.json) are authoritative.

Tested clean implementation commit: `f08712d80969eb9e4e16a604da18a00203529ccf`. Branch: `test/rc1-holochain-authority-acceptance`, stacked on `chore/rc1-local-ci` because PR #32 remains open. PR #33 remains a draft while acceptance fails. PRs #30/#32 are not merged. Evidence/documentation commits follow this tested code commit.

## Reproduction and isolation

```bash
npm run ci:local
npm run catalogue:acceptance:isolated
```

Prepare the locked npm/Cargo/browser caches and Rust WASM target as described in [local CI](local-ci.md). The opt-in acceptance command additionally requires `holochain`/`hc` 0.7.0, `kitsune2-bootstrap-srv` 0.5.1 and Linux util-linux tools (`unshare`, `mount`, `chroot`, `setpriv`, `ip`). Tested Node v22.23.4, rustc 1.99.0 (b940084d7 2026-09-28); exact OS/tool versions and source/lock hashes are in [orchestration](evidence/holochain-authority/orchestration.json).

The launcher creates unprivileged user/mount/network/PID namespaces, a minimal filesystem root with read-only installed tools/cache directories, a tracked source snapshot and a fresh HOME/Lair/conductor/build root. Existing credential, upload, conductor and other project roots are not mounted. It drops all capabilities except NET_BIND_SERVICE in the private namespace, verified before acceptance starts. Only the owned temporary tree is writable; private proc/device/tmp mounts are created for this run.

Before starting the relay or any conductor, before provisioning and before every signed zome call, it verifies a distinct namespace, only an UP loopback interface, no IPv4 routes and no default IPv6 route. Dedicated admin/app ports are 65200/65201, 65210/65211 and 65220/65221. Empty apps/interfaces and process ownership are checked before synthetic records. Failure to isolate stops execution.

The operator explicitly approved null advanced settings or exactly `advanced: {irohTransport: {relayAllowPlainText: true}}`. Every other advanced setting is rejected; both endpoint literals must remain exactly `http://127.0.0.1:9/`. Positive and negative regression tests cover approved forms, extra/duplicate/aliased settings, changed URLs and invalid namespace evidence. Holochain 0.7 otherwise refuses this HTTP relay. The launcher owns a bootstrap/relay on port 9 inside the namespace so the three conductors can communicate. It cannot contact a host service or public network through the namespace.

The real test-only coordinator invokes HDK create/update/delete/link operations against the actual compiled production integrity WASM, bypassing coordinator conveniences. It is excluded from the shipped hApp and production Cargo workspace, and its separate capability grant does not enlarge publisher/reviewer scope. Packing with/without it must preserve the production DNA hash. These are real local integrity callback tests, not a claim of malicious raw gossip or exhaustive Byzantine DHT/warrant testing. Independent reads occur on separate conductors after signed peer-info exchange and bounded consistency waits.

Only positive review writes may retry Holochain's explicit `commit could not be completed but may be retried: DepMissingFromDht` error, bounded to 30 seconds and counted in JSON. Other write failures propagate. Negative cases require their intended capability/coordinator/integrity reason; timeouts and transport failures cannot count as denials.

## Executed authority and governance matrix

| Scenario | Enforcement tested | Result |
| --- | --- | --- |
| Distinct Alice/Bob/Charlie keys; Alice/Bob proposal authors and own lists; malicious request author/approval fields cannot override authority | Signed App API plus actual action headers/signatures | PASS |
| Alice/Bob impersonation, raw publisher forgery and raw approval/playback fields | Conductor signing/capability checks and production integrity | PASS |
| Malformed proposal rejection plus valid raw control | Production integrity | PASS |
| Empty reviewer allowlist denies all three agents, including injected client roster | Coordinator and production integrity | PASS |
| Explicit Bob reviewer succeeds; Charlie denied even with review signing permission | Coordinator and production integrity | PASS |
| Allowlisted Bob self-review denied; Alice cannot confer reviewer authority | Coordinator and production integrity | PASS |
| Forged reviewer, invalid finding/reason/reference, playback/export grant attempts | Production integrity | PASS |
| Mismatched/unlisted review links, review updates and review/proposal deletion | Production integrity | PASS |
| Contradictory findings, correct signed Bob author and proposal reference, retrieval by Alice's independent conductor | Cross-conductor DHT reads and signed action headers | PASS |
| Exact publisher six-function/reviewer seven-function scopes; separate test grant; missing/invalid credentials denied | Conductor capability checks | PASS |
| Replacement reviewer credential has a new signer, exact scope and still denies self-review; findings never publish | Conductor/coordinator plus independent read | PASS |
| Revoked old disposable credential rejected | Conductor runtime capability enforcement | **FAIL** |

## Revocation security blocker

The admin API acknowledged the disposable grant's revocation, but the old credential remained usable for `my_agent_key` during the bounded 15-second probe. Actual observation: `{"acceptedBeforeIntegration": 58, "denied": false, "elapsedMs": 15015, "lifecycleCounts": {"integrated": 77, "integration_limbo": 0, "validation_limbo": 0}, "oldGrantStillListedActive": false, "sourceDeleteActions": 1}`. The final dump has zero validation/integration limbo, one authored delete, and the old grant absent from the active grant list. `acceptedBeforeIntegration` is the report counter's name, not proof that integration was pending during those calls. The test returns nonzero; it does not accept administrative metadata as proof of runtime rejection. Replacement credentials were separately checked for a new signing key and exact restricted reviewer scope. No existing credential was rotated.

A diagnostic trial allowing only an author's own CapGrant/CapClaim deletion in integrity validation did not resolve the observed failure. That speculative production change was removed. This PR changes no production integrity schema or validation logic. The failure's root cause remains unresolved; it must not be described as a proven upstream or application defect without further evidence. The preserved [earlier regression observation](evidence/holochain-authority/revocation-regression-observation.json) and final report provide reproducible evidence.

Next security work: reproduce acknowledged-versus-runtime revocation with a minimal disposable capability-only DNA, inspect the authored delete and conductor grant lookup/index lifecycle, implement a demonstrated fix in the appropriate layer, then rerun both commands. Do not use a changed endpoint, broader transport override, existing user grant, or disabled assertion to obtain a passing result.

## DNA compatibility and migration decision proposal

| Artifact | Measured DNA hash |
| --- | --- |
| Historical Sprint 6 reference at `a018f085c3f3db48faf07c3fb53f85a523d27b3f` | `uhC0kEZsIwZ8DWxGFrm78pxWtwEKCPKAxikX_2G73YpNaFt-9Emji` |
| Consolidated default empty reviewer governance | `uhC0kPfw2RDeyxqxyr-5Gu0oaQCEE-Mb_eWkS7sKJot6TRWcXmRWk` |
| Consolidated governance with this run's fresh Bob public key | `uhC0kY_3wm0RHeN-UJLfmK4tXEvtganjflv4bhsemcKXfz2h22qoY` |

Production integrity WASM SHA-256: `ba7c29cf65b450b333d93251a8e94c33a031fa052171f675347c0f6116737368`. Production and probe-packed bundles have the same integrity DNA hash. [Build provenance](evidence/holochain-authority/reference-dna-build.json) records the exact tools/source/artifacts. Historical source is rebuilt with the current locked dependencies/toolchain and build-path remapping; these reference hashes are **not** a claim about the hash deployed in the user's untouched conductor. Rebuilds with changed compiler/dependency inputs may differ. The configured hash necessarily changes with the fresh reviewer key.

Sprint 6 has VideoProposal and PublisherToProposal. Consolidation retains the VideoProposal field structure and adds RightsReview, ProposalToReview and immutable reviewer_agents DNA properties, defaulting to an empty list. Integrity WASM and properties participate in DNA identity, so historical, consolidated-empty and Bob-configured DNAs are distinct networks. Existing proposals do not appear automatically in the new DNA. A signing grant does not add a public key to reviewer governance; an allowlist change requires a new DNA/network decision.

**Proposed RC development decision, for operator review: provision a new isolated catalogue network and preserve the existing Sprint 6 network unchanged.** Do not reinstall, replace, migrate, copy source-chain databases or reinterpret old signatures. Generate reviewer identities in their intended keystores before packing, provision only their explicit reviewer scopes, and keep private keys local. Actual operator network provisioning remains unexecuted.

Any future record import/export requires explicit approval of consent, provenance, author continuity/re-signing, old/new hash mappings, deduplication/reconciliation and rollback. Rollback means returning the application to its intact prior cell/bundle while retaining both histories. It does not mean deleting immutable records or changing properties in place. No automatic migration or rollback is implemented.

## Verification, exclusions and release gates

[Full CI JSON](evidence/holochain-authority/local-ci.json): 17/17 PASS — 95 units, 26 catalogue, 8 reviewer, 4 viewer, 31 browser, 11 MoQ, 2 upload UI, fixture/VOD 1 each, creator/ingest 5 each, runner 3, Rust 4, TypeScript/Vite and both release WASM zomes. The two pre-existing live-conductor opt-ins remain excluded only from ordinary CI. The new acceptance suite is separate, opt-in and executed against genuine conductors. Acceptance has 0 skipped scenarios; each of its 54 executed cases is in the summary.

[Host safety](evidence/holochain-authority/host-safety.json): all 61 existing upload/auth metadata entries unchanged, zero added/removed upload entries and seven checked host listener processes unchanged. Verification reads metadata only. All owned conductor processes and temporary roots are cleaned up after success/failure; namespace teardown kills any remaining owned descendants. No real media, existing conductor/configuration/credential, public network or host service was modified.

No private keys, capability secrets, authentication tokens, real user records or private media paths are published in these reports. Public test keys and synthetic record references are intentional. Raw conductor logs are not published.

The release remains **PARTIAL** until revoked credentials demonstrably fail closed. Issues #20/#22 remain open with this evidence; publisher authority can be reviewed independently, while #22 also needs the operator's migration decision. Issue #21 host-specific --apply operations, Windows/platform/endurance checks, maintainer approval of local CI as hosted-check alternative, and PR review/merges remain separate. No production publishing, serving, commerce, licensing or migration has been started.
