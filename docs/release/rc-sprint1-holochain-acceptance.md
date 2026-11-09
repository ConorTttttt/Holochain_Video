# RC Sprint 1 — real Holochain authority acceptance

Status: **PARTIAL — real-agent execution blocked by the requested relay configuration.** No unexecuted security case is marked passing.

The implementation branch is stacked on `chore/rc1-local-ci` because PR #32 remains open. It does not merge #30/#32 or perform issue #21 host operations.

## Repeatable command and isolation

```bash
npm run catalogue:acceptance:isolated
```

Prepare the locked tool/browser/npm/Cargo caches as described in local-ci.md. This opt-in command additionally requires Holochain/HC 0.7.0 and Bubblewrap. It reuses local CI's clean environment, tracked source snapshot, reports and process lifecycle, and adds a minimal read-only-tools filesystem sandbox. Existing user homes, credentials, conductors, upload stores and other project worktrees are not mounted. Only a new temporary root and installed tools/registry caches are exposed. Network and PID namespaces are new, only loopback is up, external routes are absent, and no host service is stopped.

The new command builds the real catalogue WASM, a separate test-only coordinator and the historical Sprint 6 catalogue from revision a018f085c3f3db48faf07c3fb53f85a523d27b3f. It creates three distinct disposable conductor roots with fresh in-process Lair stores, dedicated ports 65200/65201, 65210/65211 and 65220/65221, validates empty app/interface lists and verifies ownership before records. Generated bootstrap and relay URLs must both be http://127.0.0.1:9/; the existing guard rejects advanced transport settings. App interfaces allow only the fixed test origin.

The test-only coordinator bypasses convenience checks using actual HDK create/update/delete/link operations against the unchanged production integrity WASM. It is not included in the shipped hApp or production Cargo workspace. Packing the production bundle with and without this coordinator verifies equal integrity DNA hashes. Its signing grant is separate from publisher/reviewer grants. No media URL, serving, publication, payment or entitlement operation exists in it.

Each successful peer read retries with explicitly exchanged signed agent info until data is visible from another conductor. A failure cannot count as an expected security denial unless its error matches the relevant capability/coordinator/integrity rejection; connection failures and timeouts cannot pass a negative case. Raw conductor diagnostics and signing material are not published. Reports include only public test agent keys, synthetic record hashes, build hashes, stage results and redacted startup diagnostics.

## Current executable blocker

A real, fresh Holochain 0.7.0 conductor rejected the exact required settings before app installation with:

> Disallowed plaintext relay URL

The installed kitsune2_transport_iroh 0.5.0 validator rejects an HTTP relay unless its `relayAllowPlainText` setting is true. Holochain 0.7.0 exposes that setting through `network.advanced.irohTransport`; it has no corresponding top-level network option. The requested combination of an HTTP relay and forbidding every advanced setting therefore cannot launch stock Holochain 0.7.0.

A narrowly scoped exception has been requested: allow only `{irohTransport: {relayAllowPlainText: true}}`, keep both URLs exactly pinned to the unreachable loopback endpoint, reject every other advanced key, and retain the filesystem and OS network isolation. That exception is not silently assumed. Until approved, the guard remains strict and the acceptance run reports FAIL before any app or record is created. Existing host services/data remain untouched.

## Planned enforcement matrix implemented by the harness

| Cases | Layer exercised on execution |
| --- | --- |
| Three distinct signed identities; Alice/Bob proposals/list ownership; spoofed request fields cannot approve or change author | Genuine signed coordinator calls |
| Signing with another agent's credentials; missing/invalid/revoked disposable grants; publisher scope; explicit reviewer scope | Conductor capability checks |
| Empty allowlist denies all three reviewers, even with signing permission | Coordinator plus direct integrity writes |
| Independent Bob review; Charlie denial; allowlisted Bob reviewing his own proposal | Coordinator plus direct integrity writes |
| Forged publisher/reviewer, invalid checksum/findings/reasons/reference, playback/export grants | Actual production integrity callbacks through test coordinator |
| Mismatched/unauthorised review links, entry updates and deletions | Actual production integrity callbacks |
| Multiple contradictory signed findings; correct author/reference; immutable unreviewed proposal flags | Cross-conductor DHT retrieval after peer exchange |

These are implemented scenarios, not reported successes. The JSON's executed case list and overall result are authoritative. Successful local callbacks are labelled integrity validation rather than malicious raw gossip injection; cross-conductor reads are labelled separately. The suite does not claim exhaustive Byzantine DHT transport or warrant testing.

## Migration decision proposal — requires review

The historical Sprint 6 entry schema is VideoProposal and link type PublisherToProposal. Consolidation adds RightsReview, ProposalToReview and immutable reviewer_agents DNA properties, defaulting to an empty list. Existing VideoProposal field structure is retained. Integrity code and properties participate in the DNA identity: old/new networks are distinct, and changing Bob's allowlisted public key creates another DNA hash.

The builds performed during startup debugging measured distinct historical and consolidated-empty hashes and verified the probe does not alter the consolidated hash. Final acceptance evidence must record the exact hashes for its tested build, governance roster and compiler flags. Rebuilt historical hashes are reference artifacts, not a claim about the hash installed in the user's untouched existing conductor. Build-path remapping is used for stable temporary-path-independent comparison; compiler/dependency changes may still change WASM/DNA hashes.

**Proposed RC development choice: provision a new isolated catalogue network after operator review, preserving the existing Sprint 6 network unchanged.** Never automatically migrate, reinstall or replace it. Do not copy source-chain databases or reinterpret old signatures as new-network findings. Old proposals do not appear automatically in the new DNA. Any future import/export must specify consent, provenance, re-signing/author continuity, hash mappings, reconciliation and rollback before operator approval. Reviewer public identities must be generated in their intended keystores before packing; private signing material stays local, and review-capable signing scope does not confer DNA authority.

Rollback means returning the application to its previous, intact cell/bundle and retaining both networks' histories. Do not delete new immutable records, overwrite the old cell or pretend roster changes are runtime revocations. No automatic rollback/migration is implemented by this harness.

## Remaining gates

Real-agent publisher/reviewer/integrity/grant cases remain unexecuted until the relay configuration conflict is resolved. #20 and #22 must remain open until actual passing evidence covers all their conditions. The full 17-stage ordinary local CI remains mandatory and is run separately; it is not weakened or replaced by the new opt-in command. Issue #21 host hardening/rotation/cleanup remains separate and no --apply operation is invoked.

## Recorded results

- Clean implementation commit for final startup attempt: `17a30ea94e61` (full SHA in [acceptance JSON](evidence/holochain-authority/acceptance.json)).
- Real-agent command: **FAIL**, blocked at start-conductors by Disallowed plaintext relay URL. Agent count **0**, security cases executed **0**, no app installation or DHT writes. Implemented publisher/reviewer/grant/mutation scenarios are **NOT RUN**, not passing/skipped successes.
- Ordinary local CI at `0c3ec63ee153`: **PASS 17/17 stages**; 95 units, 24 catalogue, 8 reviewer, 4 viewer, 31 browser, 11 MoQ, 2 upload UI, fixture/VOD 1 each, creator/ingest 5 each, runner 3, Rust 4 and both release WASM zomes. Two pre-existing live-conductor opt-ins remain manual. [Machine report](evidence/holochain-authority/local-ci.json).
- [Orchestration result](evidence/holochain-authority/orchestration.json), [acceptance summary](evidence/holochain-authority/acceptance-summary.md), and [host safety](evidence/holochain-authority/host-safety.json).
- Tool versions: Holochain 0.7.0, Rust 1.99.0, Node 22.23.4; exact versions and OS are in the JSON.
- Safety verification: 61 existing upload/auth file/directory metadata entries unchanged, seven checked host listener processes unchanged, no private file contents read for verification. All owned temporary conductor roots were cleaned up by the parent namespace lifecycle.

Reference build comparison from a recorded debugging attempt (not final acceptance and not deployed-user hashes):

| Artifact | Measured DNA hash |
| --- | --- |
| Original Sprint 6 reference | `uhC0k3ezthDUCxddclzT4kX_AzSq0T6QnFGBkTaPHLc97n1MId6mJ` |
| Consolidated empty-governance reference | `uhC0kI_CLf9FK07L4p775WI6wv6rfWMYsQ3GMetnE9d89b5gAwSZ1` |
| Configured reviewer network | NOT BUILT — no reviewer identity installed |

[Reference build provenance](evidence/holochain-authority/reference-dna-build.json) records the actual integrity WASM checksum, tool versions and source hash. Production/probe bundles had identical DNA hashes within that build. Temporary source paths affected those debugging-build hashes; the final harness remaps its temporary build prefix to `/build` for future comparisons. These numbers must not be substituted for an audit of an existing deployed bundle.
