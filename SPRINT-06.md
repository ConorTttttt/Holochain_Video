# Sprint 06 — Agent-authored Holochain video catalogue proposals

## Status and what is implemented

Sprint 6 integrates on `main` after the verified and merged Sprint 5. It adds an **independent Holochain 0.7 video catalogue DNA**, a real AppWebsocket client, and an explicit unreviewed-proposal workflow from the Sprint 5 quarantine receipt. It does **not** add an approved publish operation or a publicly playable video URL.

Sprints 1–5 have been merged; Sprint 3 MoQ Chrome tests and Sprint 5 pause/restart-resume uploads passed on the user's Linux machine. Sprint 6 requires separate real-conductor and two-agent sign-off. GitHub CI and real Holochain WASM/conductor tests are separate acceptance gates.

## Trust model

- The browser must connect to a real local Holochain 0.7 App API interface with an app-scoped authentication token and authorised zome-call signing credentials. **An app auth token alone is not a magic substitute for permitted signing credentials.**
- The coordinator zome derives `publisher` using `agent_info()?.agent_initial_pubkey`. There is no publisher or agent public key parameter in `submit_video_proposal`.
- The integrity zome validates that the signed action's author matches `publisher`, that the SHA-256 is lowercase hex and byte count is plausible, that required fields have valid formats, and that the rights and playable flags are **unreviewed/false**.
- Agent-to-proposal links must be authored by the same Holochain agent as both the base and target. Append-only proposals cannot be deleted or self-approved in this DNA version.
- The proposal is a **public DHT metadata entry** even though it cannot be used to play a video. The user must explicitly consent to sharing the title, display name, synopsis, source checksum and future offer intention.
- A proposal's actual source content is not put onto the DHT. The SHA-256 in a receipt comes from a local, unauthenticated development upload service, so it does **not** independently prove who uploaded the file, legal rights, or which creator agent owns it.
- No indexed public catalogue, reviewed publication, downloadable purchase file, buyer entitlement, DRM, payment or regional licence enforcement exists yet.

## Holochain compatibility

Match the separate upstream `holochain-moq` project: Holochain 0.7.x, HDK 0.7.0, HDI 0.8.0, JavaScript `@holochain/client` 0.21.0.

- [Holochain 0.7 compatibility table](https://developer.holochain.org/resources/compatibility/holochain-0.7/)
- [Holochain entries and integrity validation](https://developer.holochain.org/build/entries/)
- [Holochain JS AppWebsocket authentication/signing example](https://github.com/holochain/holochain-client-js)
- [Holochain front end connection guide](https://developer.holochain.org/build/connecting-a-front-end/)

## Building the separate video catalogue hApp

Requires Rust and `wasm32-unknown-unknown` target, plus Holochain 0.7-compatible `hc` CLI in your local development shell.

```bash
rustup target add wasm32-unknown-unknown
cargo test --manifest-path dna/video_catalogue/Cargo.toml
RUSTFLAGS='--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined' cargo build --manifest-path dna/video_catalogue/Cargo.toml --release --target wasm32-unknown-unknown
hc dna pack dna/video_catalogue/workdir
hc app pack dna/video_catalogue/workdir
```

This should produce a `video_catalogue.happ` bundle in `dna/video_catalogue/workdir` after its WASM compilation. **It does not automatically install or enable a conductor app.** That is a separate authorised user/admin operation.

For browser connections the development CSP permits the fixed 127.0.0.1:65001 App API port (not a localhost-wide WebSocket wildcard). To install, run a Holochain 0.7 conductor/sandbox and, from its **Admin API**, install and enable the generated hApp for a real agent. Attach a localhost App interface (example port 65001) with allowed origin `http://127.0.0.1:5173`, issue an app authentication token for the installed app, and authorise zome-call signing credentials for this cell. The project's browser tab does **not** connect to the Admin API, install hApps, request signing grants, or store keystore secrets.

An app-scoped token is necessary but may not be sufficient for browser-side `callZome` signing. If your runtime does not provide signing credentials to the browser, zome calls will fail until you explicitly provision credentials using the official Holochain client's `setSigningCredentials(cell_id, credentials)` flow in a trusted development environment. **No keys are generated, exported or persisted by this sprint's UI.** This limits initial manual end-to-end verification; do not claim a completed signed publish until you have verified it on a real conductor.

## Connecting Sprint 5 upload receipts

1. From the Sprint 6 branch, install dependencies and run `npm run dev:ingest` with the opt-in local tus upload service. This preserves the MP4/HLS web playback and live lab.
2. In **Creator Studio**, upload a legal test video to local quarantine with rights declarations.
3. Use **Download quarantine receipt JSON** after the upload completes. The Sprint 6 receipt now also includes `rightsBasis` and `exportPermissionClaimed`; older Sprint 5 receipts lack these fields and must not be silently treated as verified.
4. In **Catalogue proposals**, import that JSON, connect to your installed `video_catalogue` App interface using your app-scoped token and signing setup, and explicitly consent to public metadata replication.
5. Click **Create signed review proposal**. The coordinator creates an immutable action signed by the authenticated agent; the integrity zome enforces its author binding. The UI lists the caller's proposals.
6. **The video itself remains quarantined**, not available publicly, regardless of the proposal's existence.

Start locally:

```bash
git fetch origin sprint-6/signed-catalogue-proposals:refs/remotes/origin/sprint-6/signed-catalogue-proposals
git switch --track -c sprint-6/signed-catalogue-proposals origin/sprint-6/signed-catalogue-proposals
npm install
npm run demo:vod
npm run test
npm run build
npm run dev:ingest
```

For ordinary browser UI without an upload service, use `npm run dev`. You can still view the Catalogue proposals tab, import a test receipt, and see that submitting is disabled without a live conductor connection.

## Security requirements and exclusions

- Do not put raw video, contracts, signed URLs, payment details, viewer history, access tokens, signing credentials or private keys in public DHT proposals.
- Do not confuse a creator's display name with Holochain agent authority; signature identifies which agent authored a record, **not** whether that agent owns the copyright.
- No moderation/review role or trusted rights-attestation model exists yet. An irreversible public DHT proposal must not include private content.
- Localhost access and application-scoped token authorisation still depend on correct conductor allowed-origins. Never expose its Admin API to a public browser.
- The prototype's signing credential bootstrap, production deployment, cross-conductor tests and App API failure recovery remain unsolved.

## Acceptance checklist

- [ ] Rust coordinator/integrity compile on Holochain 0.7; unit tests pass.
- [ ] WASM build and hApp packaging validated.
- [ ] JS contract, proposal and mocked API-client tests pass.
- [ ] Existing MP4/HLS, Creator Studio and tus ingest browser regressions pass.
- [ ] Real two-agent conductor tests: Alice's proposal recorded as Alice, Bob cannot author an Alice proposal/link.
- [ ] Invalid SHA, mismatched publisher and false rights-verification attempts rejected by integrity validation.
- [ ] Real browser app-scoped authentication and signing granted; proposal appears under the correct agent.
- [ ] No public playable URL/approved rights/commerce introduced.
- [ ] Offline purchase and rental/subscription offerings remain **intent-only**.

## Next milestone (not started)

Trusted rights-review authorities, reviewed asset manifests and enforceable publication workflow. The design must define an auditable review decision entry signed by an authorised reviewer, verified media packaging and a rights-consistent public media origin. A video must never advance from quarantined metadata to publicly playable based on creator self-assertion alone.

## Developer-only Holochain app/setup helper (added)

Instead of manually creating a cell, App API, token and signing grant, an operator can **explicitly** run the local Admin API setup helper from their own terminal, after compiling/packing the hApp and starting an authorised local Holochain conductor:

```bash
npm run catalogue:setup -- \\
  --admin 65000 --app 65001 \\
  --happ dna/video_catalogue/workdir/video_catalogue.happ \\
  --output .local-catalogue-auth.json
```

The CLI installs a new `video_catalogue` hApp/agent, enables it, authorises Holochain client zome-call signing for that cell, attaches a loopback App API and issues an app-scoped token. It **does not** run in the browser. The output file contains **sensitive token and signing key material**, is created mode 0600, cannot overwrite an existing file and is gitignored. Keep it private and delete it when done testing. The local Admin API itself must allow origin `http://127.0.0.1:5173` for this local setup command.

In the Catalogue proposals tab select **Import local catalogue authentication file**, choose that JSON, then connect. The browser checks that the granted cell matches the app's provisioned cell before enabling the signing credentials for this tab. No secrets are sent to GitHub, Notion, the upload server or the Holochain DHT. The browser's temporary signing credentials remain in process memory until the page is closed; closing the tab clears that process memory, while revoking the grant in the conductor is a separate administrative operation.

**This helper has not been tested against a real conductor yet.** Installation, `AdminWebsocket.authorizeSigningCredentials`, hApp role compatibility and browser signing must all pass manual integration before the PR can be considered ready. A token or key file is not a backup of the agent's source chain or keystore.
