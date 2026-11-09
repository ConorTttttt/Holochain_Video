> Historical sprint record. Current integrated status, safe test setup and remaining gates: [RC Sprint 1 report](docs/release/rc-sprint1-report.md).

# Sprint 07 — Independent reviewer governance and recorded rights findings

## Status and gate

This branch `sprint-7/reviewer-governance` builds on **unmerged Sprint 6**. It adds a **real Holochain 0.7 reviewer role embedded in immutable DNA properties**, an independently authored review entry, a proposal-to-review index, and a read-only inspector plus reviewer action in the video catalogue UI. This is *not yet a public content release*. All video bytes remain in quarantine; no creator can self-publish by asserting rights.

At the start of Sprint 7, prior CI confirmed **Sprint 6 was red** (Rust ProposalResult was missing Debug; JavaScript tests disagreed with the client variant shape and an auth-file assertion). Repairs are included on this new stacked branch; green CI must be observed before review is complete.

## Governance design

- `ReviewGovernance { reviewer_agents: Vec<AgentPubKey> }` is read via the HDI `#[dna_properties]` mechanism, which participates in the DNA hash and is validated by every peer.
- **Empty reviewer list by default means all review writes are denied.** Do not claim a configured reviewer until an actual public agent key has been added to `dna/video_catalogue/workdir/dna.yaml` **before packing**.
- `submit_rights_review` derives reviewer identity from `agent_info()?.agent_initial_pubkey` on the actual Holochain agent's source chain. The UI does not transmit a reviewer field.
- The integrity zome verifies the signed action author belongs to the immutable reviewer allowlist and differs from the signed target proposal's publisher. The review must point to a valid proposal action.
- Accepted findings are strictly one of `evidence_checked`, `rejected` and `needs_information`; reasons are non-sensitive codes. There is **no free-text evidence field**.
- `RightsReview` always carries `grants_playback=false` and `grants_export=false`; integrity rejects any contrary claim. Recording `evidence_checked` is *not* an online playback/export authorisation.
- Reviewer-created links use the referenced proposal's **ActionHash** as base and the review's ActionHash as target. Integrity requires an authorised linker and a matching, same-author review target. Updates/deletions are forbidden.
- Conflicting or repeated decisions remain visible as separate immutable records, not an automatic "approved" state. Revocations and reviewer roster changes require governance and DNA/network migration design; **not implemented**.
- Raw video, private licences/contracts, payment/access records, URLs and keys never enter these public review entries.

## Important Holochain compatibility / migration consequence

This adds an integrity-zome entry and link type, so **the DNA hash changes**. The Sprint 6 `video_catalogue.happ` and any earlier network are NOT drop-in compatible. Previously written proposals do not magically migrate. Reviewers and creators must run on the same new, correctly configured DNA hash/network.

The original separate `holochain-moq` DNA is unchanged; this is solely a new version of Holochain Video's experimental catalogue DNA.

## Setting up a genuine reviewer identity

### 1. Create the REVIEWER public key in a real conductor

A separate, locally administered Holochain 0.7 conductor is needed for a reviewer identity independent of the publisher. The tool below only generates a key in that conductor's keystore and **prints its public portion**; it does not export a secret:

```bash
npm run catalogue:reviewer-key -- --admin 65000
```

Use the real admin port of the conductor that will later run the reviewer agent. Save the **public** key shown.

### 2. Configure immutable reviewer policy *before* DNA packaging

Edit `dna/video_catalogue/workdir/dna.yaml`:

```yaml
integrity:
  network_seed: ~
  properties:
    reviewer_agents:
      - "uhCAkYOUR_REAL_REVIEWER_AGENT_PUBLIC_KEY"
```

Do not use placeholders or a publisher's own key. The original manifest starts with `reviewer_agents: []`, which deliberately prevents any review writes.

Because integrity properties determine the DNA hash, **all participating agents must install the same packed DNA**. Replacing the key creates a new network, not a runtime permission update.

### 3. Build and pack the DNA

```bash
rustup target add wasm32-unknown-unknown
cargo test --manifest-path dna/video_catalogue/Cargo.toml
RUSTFLAGS='--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined' cargo build --manifest-path dna/video_catalogue/Cargo.toml --release --target wasm32-unknown-unknown
hc dna pack dna/video_catalogue/workdir
hc app pack dna/video_catalogue/workdir
```

### 4. Install the same hApp in distinct publisher/reviewer conductors

The existing `catalogue:setup` helper installs the hApp and grants local signing credentials. For the reviewer, use the PUBLIC key already generated in their keystore:

```bash
npm run catalogue:setup -- --reviewer \\
  --admin 65000 --app 65001 \\
  --happ dna/video_catalogue/workdir/video_catalogue.happ \\
  --output .local-catalogue-reviewer-auth.json \\
  --agent-key uhCAkYOUR_REAL_REVIEWER_AGENT_PUBLIC_KEY
```

Use appropriate other conductor/port pair for a publisher. **Do not reuse another conductor's agent public key unless that conductor really owns the keystore identity.** The two conductors need the same exact DNA and normal Holochain network access. Auth files contain **sensitive app tokens and signing grants**; keep local, mode 0600, gitignored, and do not share them.

### 5. Use the browser

In `Catalogue proposals`, import the selected local auth file and connect. For a publisher, import a Sprint 5 quarantine receipt and create an unreviewed proposal. Copy its Holochain **ActionHash**.

For a separately authorised reviewer, connect using that reviewer's own conductor credentials, enter the proposal ActionHash in **Independent rights review**, choose **Inspect proposal and findings**, then select a coded finding and use **Record signed review finding**. The app will refuse a same-agent self-review, and the DNA validates it regardless of UI.

Unlisted reviewers see "no reviewer authority" and cannot submit. Reader access to already published review metadata does not imply write authority.

## Tests

```bash
npm install
npm run demo:vod
npm run test
npm run test:review
npm run build
npx playwright install chromium
npm run test:browser
cargo test --manifest-path dna/video_catalogue/Cargo.toml
RUSTFLAGS='--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined' cargo build --manifest-path dna/video_catalogue/Cargo.toml --release --target wasm32-unknown-unknown
```

These automated tests check contract shapes, invalid self-authorisation, Rust field invariants and browser no-conductor fail-closed behaviour. **They do not substitute for two-agent Holochain DHT validation.**

## Acceptance gates

- [ ] Repairs to inherited Sprint 6 JS and Rust tests pass.
- [ ] Review integrity/coordinator compiles on Holochain 0.7, including WASM target.
- [ ] JavaScript, TypeScript and browser (without conductor) regressions pass.
- [ ] With `reviewer_agents: []`, reviewer write is rejected by actual DNA validation.
- [ ] With trusted reviewer key configured, a real independent agent can sign one decision.
- [ ] A publisher attempting self-review or using an unlisted reviewer key gets a DNA rejection.
- [ ] Forged `grants_playback=true`, `grants_export=true`, and mismatched links are rejected.
- [ ] Multiple or contradictory review decisions remain separate; no automatic "approved/playable".
- [ ] Reviewers and publisher share the same DNA hash and their credentials remain private.
- [ ] No quarantined video accessible from public network routes or sold to buyers.

## What still prevents publication

A reviewed metadata entry is not sufficient to distribute video. Next release gates must include actual rights-evidence verification practices, trusted reviewer roster/membership recovery, scanning and processing of untrusted media, source/HLS checksums signed or attested by the processing service, secure authorised playback origins, safety reports and takedown/appeals, data retention, and explicit rental/subscription/permanent-export delivery policies. A public playback transition must be implemented and independently tested later.

**Never add a public "Publish" button just because a review record says `evidence_checked`.**


### WASM getrandom dependency note

Holochain WASM has no browser JavaScript runtime. Its zomes don't require ambient OS randomness. A transitive `getrandom` v0.3 dependency must therefore build with the explicit `getrandom_backend="unsupported"` cfg, **not** `wasm_js`; any call into that randomness backend will fail at runtime rather than forge entropy. This setting applies only to the WASM build command, not the native Rust tests or production browser. The CI uses the same command.


### Rust 1.96 Holochain host import change

Rust 1.96 no longer passes `--allow-undefined` to `wasm-ld` by default. Holochain zomes **intentionally import conductor-provided `__hc__*` functions**, so WASM-only builds now set `-C link-arg=--allow-undefined`. This is *not* a blanket production safety sign-off: package the WASM, inspect host imports and test against the real Holochain conductor. Native Rust compilation does not use this linker flag.
