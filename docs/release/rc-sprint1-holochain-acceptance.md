# RC Sprint 1 — real Holochain authority acceptance

Status: **real-agent matrix PASS — 64 PASS, 0 FAIL, 0 skipped** on three disposable Holochain 0.7.0 conductors (plus a disposable fourth agent for the rotation tool). Ordinary local CI: **17/17 PASS**. Both on clean commit `288e74730687ab19cee3574ba2f7e254ca123a43`. The runtime revocation failure recorded at `be3eb80` is root-caused and fixed in the application layer; the production DNA is unchanged. **Release still has open blockers** (see [Remaining release blockers](#remaining-release-blockers)), most importantly that production integrity validation makes peers warrant an agent that revokes its own capability grant.

The case-by-case [acceptance summary](evidence/holochain-authority/acceptance-summary.md) and [JSON](evidence/holochain-authority/acceptance.json) are authoritative. Root-cause evidence: [revocation-root-cause.json](evidence/holochain-authority/revocation-root-cause.json). Unmodified-baseline re-run: [revocation-baseline-be3eb80.json](evidence/holochain-authority/revocation-baseline-be3eb80.json).

Branch history: stacked on `test/rc1-holochain-authority-acceptance` (PR #33) → `chore/rc1-local-ci` (PR #32) → `release/rc1-sprint1-consolidation` (PR #30). None is merged.

## Reproduction and isolation

```bash
npm run ci:local
npm run catalogue:acceptance:isolated
```

Prepare the locked npm/Cargo/browser caches and Rust WASM target as described in [local CI](local-ci.md). The opt-in acceptance command additionally requires `holochain`/`hc` 0.7.0, `kitsune2-bootstrap-srv` 0.5.1 and Linux util-linux tools (`unshare`, `mount`, `chroot`, `setpriv`, `ip`). The capability-only root-cause reproduction is separate and documented in [tests/revocation-repro](../../tests/revocation-repro/README.md).

The launcher creates unprivileged user/mount/network/PID namespaces, a minimal filesystem root with read-only installed tools/cache directories, a tracked source snapshot and a fresh HOME/Lair/conductor/build root. Existing credential, upload, conductor and other project roots are not mounted. It drops all capabilities except NET_BIND_SERVICE in the private namespace, verified before acceptance starts. Only the owned temporary tree is writable; private proc/device/tmp mounts are created for this run.

Before starting the relay or any conductor, before provisioning and before every signed zome call, it verifies a distinct namespace, only an UP loopback interface, no IPv4 routes and no default IPv6 route. Dedicated admin/app ports are 65200/65201, 65210/65211 and 65220/65221. Empty apps/interfaces and process ownership are checked before synthetic records. Failure to isolate stops execution.

The operator explicitly approved null advanced settings or exactly `advanced: {irohTransport: {relayAllowPlainText: true}}`. Every other advanced setting is rejected; both endpoint literals must remain exactly `http://127.0.0.1:9/`. The launcher owns a bootstrap/relay on port 9 inside the namespace so the three conductors can communicate. It cannot contact a host service or public network through the namespace.

The real test-only coordinator invokes HDK create/update/delete/link operations against the actual compiled production integrity WASM, bypassing coordinator conveniences. It is excluded from the shipped hApp and production Cargo workspace, and its separate capability grant does not enlarge publisher/reviewer scope. Packing with/without it must preserve the production DNA hash. Independent reads occur on separate conductors after signed peer-info exchange and bounded consistency waits.

Only positive review writes may retry Holochain's explicit `DepMissingFromDht` error, bounded to 30 seconds. Every capability refusal must be the conductor's exact `zome_call_unauthorized` response with reason `BadCapGrant` (`isCapabilityDenial`); timeouts, transport errors, resets, malformed responses, `BadNonce`, `BlockedProvenance` and zome/integrity errors never count as a refusal.

### Environment of the recorded 2026-11-13 runs

A fresh disposable cloud container: Linux 6.18 (kernel built without IPv6), Node v22.23.4, rustc/cargo 1.99.0 (b940084d7 2026-09-28), `holochain`/`hc` 0.7.0 and `kitsune2_bootstrap_srv` 0.5.1 built from crates.io with `cargo install --locked`. It had no user conductor, credentials or uploads, so [host safety](evidence/holochain-authority/host-safety.json) was **not** re-measured; that file is from the operator run of 2026-11-09. Two environment-only adaptations, no repository change:

- `holochain` was launched through a wrapper that preloads a 12-line `socket()` shim mapping `EAFNOSUPPORT` for `AF_INET6` to `EADDRNOTAVAIL`, so the unmodified conductor takes its own documented IPv4-only fallback in `holochain_websocket::dual_bind`. Loopback-only isolation is unchanged.
- Playwright 1.65.0 expects Chromium build 1254; the container ships 1243, exposed through a symlink `PLAYWRIGHT_BROWSERS_PATH` (browser UI stages only).

## Root cause of the runtime revocation failure

Reproduced first on the unmodified PR head `be3eb80`: `ci:local` 17/17 PASS; acceptance **53 PASS / 1 FAIL** with the old reviewer credential accepted 57 times in 15.2 s after the Admin API acknowledged revocation (0 validation/integration limbo, one authored Delete) — the same signature as the original report.

Holochain 0.7.0 cause, from its source and confirmed on a real conductor:

1. `RevokeZomeCallCapability` re-queries the grant entry and writes `Delete { deletes_address: <grant action>, deletes_entry_address: EntryHash(re-serialised entry) }`.
2. `GrantedFunctions::Listed` is a Rust `HashSet`. A re-deserialised set of two or more functions usually serialises in a different order, so `deletes_entry_address` names an entry hash that does not exist.
3. `ListCapabilityGrants` derives `revoked_at` from `deletes_address` (action hash), so the grant is reported revoked.
4. Zome-call authorisation (`DhtStore::valid_cap_grants`) excludes a grant only if a Delete names its **entry hash** (`DeletedRecord.deletes_entry_hash`). It finds none and keeps authorising the signer — on every App connection and after restart. It is not a timing or integration issue: the Delete and its index are written in the same transaction that acknowledges the call.

Evidence:

| Experiment | Result |
| --- | --- |
| Pure-type proof with `holochain_integrity_types` 0.7.0, 1000 trials each | Delete entry address ≠ grant entry hash: `all` 0, 1 function 0, 2 functions ~45%, 6 functions ~99%, 7 functions ~99.5% |
| Real conductor, capability-only DNA, only the grant shape varied | Revoked signer refused 5/5 (1 function), 2/5 (2 functions), **0/5 (7 functions)**, 2/2 (`all`) — identical on the same connection, a new App connection and after restart |
| Same, across all 17 revocations | Runtime refusal occurred **if and only if** the conductor's Delete named the grant's own entry hash |
| Video acceptance, same conductor/agent/DNA | One-function grant: entry matches, refused. Pre-fix 6-function credential: entry mismatch, still authorised |

This explains why a minimal capability-only test passes: a grant of all functions, or of one function, serialises deterministically. The Video publisher (6) and reviewer (7) grants did not. By source inspection, Holochain 0.7.1 still uses a `HashSet` and still re-hashes on revoke (untested at runtime). The HDK `delete` host function uses the original action's entry hash and is not affected.

Two related 0.7.0 facts, also verified: `ListCapabilityGrants` with `include_revoked:false` returns **no grants at all** (so the old harness's "absent from the active listing" observation proved nothing), and a stopped conductor's cells start asynchronously after restart (`CellDisabled` until running).

## Fix (application layer; production DNA unchanged)

[`scripts/catalogue-signing-grant.mjs`](../../scripts/catalogue-signing-grant.mjs) issues every signing credential as **one Assigned grant per permitted function**, all sharing the credential's single cap secret and single signing-key assignee. Their union is exactly the existing publisher (6) or reviewer (7) scope; no grant lists two functions, none uses `all`. The credential file format, client signing and conductor checks are unchanged. A partially issued credential is revoked before the error is rethrown.

- `catalogue:setup` and `catalogue:grant-rotate` issue revocable credentials.
- Rotation audits the old signer from the desensitised listing (`include_revoked:true`, filtered locally) and accepts only grants the 0.7.0 conductor can revoke at runtime (`all`, or one function). A credential issued as one multi-function grant is refused with `legacy_multi_function_grant_not_revocable` **before anything is written**. Rotation revokes every grant of the old signer and requires the old signer to receive the exact `BadCapGrant` refusal; any other error fails the rotation.
- Production integrity and coordinator code, DNA properties and grant scopes are unchanged: production integrity WASM SHA-256 and the empty-governance DNA hash are identical to the PR #33 values.

## Executed authority and governance matrix

| Scenario | Enforcement tested | Result |
| --- | --- | --- |
| Distinct Alice/Bob/Charlie keys; Alice/Bob proposal authors and own lists; malicious request author/approval fields cannot override authority | Signed App API plus actual action headers/signatures | PASS |
| Alice/Bob impersonation (exact `BadCapGrant`), raw publisher forgery and raw approval/playback fields | Conductor signing/capability checks and production integrity | PASS |
| Malformed proposal rejection plus valid raw control | Production integrity | PASS |
| Empty reviewer allowlist denies all three agents, including injected client roster | Coordinator and production integrity | PASS |
| Explicit Bob reviewer succeeds; Charlie denied even with review signing permission | Coordinator and production integrity | PASS |
| Allowlisted Bob self-review denied; Alice cannot confer reviewer authority | Coordinator and production integrity | PASS |
| Forged reviewer, invalid finding/reason/reference, playback/export grant attempts | Production integrity | PASS |
| Mismatched/unlisted review links, review updates and review/proposal deletion | Production integrity | PASS |
| Contradictory findings, correct signed Bob author and proposal reference, retrieval by Alice's independent conductor | Cross-conductor DHT reads and signed action headers | PASS |
| Exact publisher 6-function / reviewer 7-function scopes as single-function grants; separate test grant; missing, invalid and wrongly scoped grants refused with `BadCapGrant` | Conductor capability checks | PASS |
| Revocation acknowledged; all 7 revoked functions refused **immediately** on the same App connection | Conductor runtime capability enforcement | PASS |
| Each conductor Delete names its revoked grant's entry hash (7/7) | Source chain | PASS |
| Revoked credential refused (7/7 functions) on a **new App connection** | Conductor runtime capability enforcement | PASS |
| Replacement reviewer credential: new signer and secret, exact scope, works; cannot call the test coordinator; still denies self-review | Conductor/coordinator | PASS |
| Findings never authorise publication, playback or export | Independent read | PASS |
| After **restarting Bob's disposable conductor**: revoked credential refused (7/7), replacement works with exact scope and stays restricted, self-review denied | Conductor runtime after restart | PASS |
| `catalogue:grant-rotate` refuses a pre-fix multi-function credential without creating/revoking anything; rotates a revocable credential end to end; old signer refused on a new connection (6/6); replacement cannot review | Real rotation tool, disposable fourth agent | PASS |
| Same-conductor characterisation: refusal coincides with the Delete naming the grant entry (one-function: refused; pre-fix multi-function: still authorised) | Conductor runtime | PASS |

## Remaining release blockers

1. **Peers warrant an agent for revoking its own grant (production integrity).** Production integrity returns `Invalid("…append-only…")` for every `FlatOp::Delete`. Holochain 0.7.0 invokes all integrity zomes for a Delete of a CapGrant, and issues warrants for app-validation rejections by default. Observed (non-gating) in the acceptance runs: Charlie's conductor held 7 warrant ops against Bob, one per Bob revocation Delete; Alice held 2 against Charlie's 2 revocation Deletes. Not every run captured every warrant within the 45 s window, so counts vary between runs. Effects of warrants on peer connectivity (blocking) were not measured. This is independent of the runtime fix and is **not** changed here: it requires a separately reviewed integrity change (narrowly allowing an author's own CapGrant Delete) and therefore a DNA/network decision, which fits the new-network proposal below. With single-function grants a rotation writes one Delete per function (6 or 7) instead of one.
2. **Credentials already issued as one multi-function grant cannot be revoked on 0.7.0.** That includes credentials created by `catalogue:setup` before this change and any earlier rotated three-function grants. `catalogue:grant-rotate` now refuses them instead of writing an ineffective Delete. A Sprint 6 credential granted for all functions remains revocable. Retiring the old cell/network (proposal below) is the remaining mitigation; issue #21 host operations remain manual and unexecuted.
3. **Upstream Holochain defect (to report; not filed by this work).** `RevokeZomeCallCapability` should take `deletes_entry_address` from the grant's Create action (as the HDK `delete` host function does), or `GrantedFunctions::Listed` should serialise deterministically. The reproduction under `tests/revocation-repro` is suitable for an upstream report. This app-layer workaround can be removed once a fixed conductor is adopted.
4. Unchanged from before: operator migration decision for #22, Windows/platform/endurance checks, maintainer approval of local CI as the hosted-check alternative, host-safety re-measurement on the operator host, and PR review/merges.

## DNA compatibility and migration decision proposal

| Artifact | Measured DNA hash |
| --- | --- |
| Historical Sprint 6 reference at `a018f085c3f3db48faf07c3fb53f85a523d27b3f` | `uhC0kEZsIwZ8DWxGFrm78pxWtwEKCPKAxikX_2G73YpNaFt-9Emji` |
| Consolidated default empty reviewer governance | `uhC0kPfw2RDeyxqxyr-5Gu0oaQCEE-Mb_eWkS7sKJot6TRWcXmRWk` |
| Consolidated governance with this run's fresh Bob public key | `uhC0kY_3wm0RHeN-UJLfmK4tXEvtganjflv4bhsemcKXfz2h22qoY` |
| 2026-11-13 run: consolidated default empty reviewer governance | `uhC0kPfw2RDeyxqxyr-5Gu0oaQCEE-Mb_eWkS7sKJot6TRWcXmRWk` (unchanged) |
| 2026-11-13 run: governance with that run's fresh Bob key | `uhC0kxBaOZSSc16HVxGo5OiTgHq7d_42f83IsYDNOyeoOauIfynyn` |

Production integrity WASM SHA-256: `ba7c29cf65b450b333d93251a8e94c33a031fa052171f675347c0f6116737368`. Production and probe-packed bundles have the same integrity DNA hash. [Build provenance](evidence/holochain-authority/reference-dna-build.json) records the exact tools/source/artifacts. Historical source is rebuilt with the current locked dependencies/toolchain and build-path remapping; these reference hashes are **not** a claim about the hash deployed in the user's untouched conductor. Rebuilds with changed compiler/dependency inputs may differ. The configured hash necessarily changes with the fresh reviewer key. The rebuilt historical Sprint 6 reference hash also varied between the 2026-11-13 runs (pre-existing behaviour of that reference rebuild; it is not used for any acceptance decision).

Sprint 6 has VideoProposal and PublisherToProposal. Consolidation retains the VideoProposal field structure and adds RightsReview, ProposalToReview and immutable reviewer_agents DNA properties, defaulting to an empty list. Integrity WASM and properties participate in DNA identity, so historical, consolidated-empty and Bob-configured DNAs are distinct networks. Existing proposals do not appear automatically in the new DNA. A signing grant does not add a public key to reviewer governance; an allowlist change requires a new DNA/network decision.

**Proposed RC development decision, for operator review: provision a new isolated catalogue network and preserve the existing Sprint 6 network unchanged.** Do not reinstall, replace, migrate, copy source-chain databases or reinterpret old signatures. Generate reviewer identities in their intended keystores before packing, provision only their explicit reviewer scopes, and keep private keys local. Actual operator network provisioning remains unexecuted.

Any future record import/export requires explicit approval of consent, provenance, author continuity/re-signing, old/new hash mappings, deduplication/reconciliation and rollback. Rollback means returning the application to its intact prior cell/bundle while retaining both histories. It does not mean deleting immutable records or changing properties in place. No automatic migration or rollback is implemented.

## Verification, exclusions and release gates

[Full CI JSON](evidence/holochain-authority/local-ci.json): 17/17 PASS on `288e747` — 95 units, 37 catalogue (36 pass + the 1 pre-existing live-conductor opt-in skip; includes 10 new signing-grant unit tests), 8 reviewer, 4 viewer, 31 browser (+1 pre-existing opt-in skip), 11 MoQ, 2 upload UI, fixture/VOD 1 each, creator/ingest 5 each, runner 3, Rust 4, TypeScript/Vite and both release WASM zomes. [Acceptance orchestration](evidence/holochain-authority/orchestration.json) and [acceptance JSON](evidence/holochain-authority/acceptance.json): 64/64 PASS, 0 skipped, `dirty:false`.

Layers are kept distinct: unit tests (`tests/catalogue-signing-grant.test.mjs`, no conductor) cover issuance, audit, revocation and refusal classification; isolated integration tests run in `ci:local`; real-conductor tests are the 64 acceptance cases; real runtime capability rejection is the subset requiring an exact `BadCapGrant` from a live conductor after revocation (same connection, new connection, restart, rotation tool).

No private keys, capability secrets, authentication tokens, real user records or private media paths are published in these reports. Public test keys and synthetic record references are intentional. Raw conductor logs are not published.

Issues #20/#22 can be re-evaluated with this evidence; #22 still needs the operator's migration decision and blocker 1 above. No production publishing, serving, commerce, licensing, migration, real credential rotation or merge has been performed.
