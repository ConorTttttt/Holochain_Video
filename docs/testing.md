# Testing

For isolated, offline execution of the full matrix, run `npm run ci:local`. For development feedback, run `npm run ci:local:quick`. Preparation, reports and acceptance policy: [local CI](release/local-ci.md).

Run from the consolidated checkout with synthetic fixtures. Node tests and Chromium suites never require a real conductor by default.

```bash
npm ci
npm run demo:vod
npm test
npm run test:fixtures
npm run test:vod
npm run test:creator
npm run test:ingest
npm run test:catalogue
npm run test:review
npm run test:viewer
npm run build
npx playwright install --with-deps chromium
npm run test:browser
npm run test:live-ui
npm run test:upload-ui
cargo test --locked --manifest-path dna/video_catalogue/Cargo.toml
RUSTFLAGS='--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined' cargo build --locked --manifest-path dna/video_catalogue/Cargo.toml --release --target wasm32-unknown-unknown
```

`.github/workflows/ci.yml` replaces eight duplicated historical sprint workflows with two hosted regression jobs: application and Holochain. Their matrix is also available through the local runner without paid runners; any change to protected-branch acceptance requires explicit maintainer approval. Both run on pull requests and main/release pushes. Browser failure traces go to separate test-results/browser, moq and ingest directories and are uploaded on failure. npm ci and Cargo --locked make dependency resolution reproducible.

Ingest Node tests use mkdtemp storage and refuse an already served 4785. Upload Playwright allocates its own temporary storage; dev-ingest preflights the port before requests. Browser suites never reuse existing Vite servers. On a host with existing services, use an isolated network namespace rather than stopping or reusing them. Consolidation used `unshare -Urn bash`, brought up only its loopback with `ip link set lo up`, then ran each suite inside it. No real upstream service is reachable there.

The native-WebSocket catalogue simulator uses synthetic per-run ed25519 credentials and verifies signatures in Node under the actual signing WASM/CSP. Negative coverage includes token/grant denial, wrong identity, no credentials, no self-review, unlisted reviewers, scrubbed errors and false publication flags. MoQ mock tests cover owner tokens, stale stop, private denial, reconnect, cancellation and cleanup. These are contract tests, not proof of real conductor DHT or QUIC behaviour.

CATALOGUE_LIVE_AUTH and live browser tests are explicit opt-ins; never set them in ordinary CI. Do not enable live submission against the existing/public network. Use the fail-closed fresh-sandbox runbook for real two-agent validation. Windows, real independent-reviewer validation, host grant rotation/origin hardening/cleanup, long-duration playback and real MoQ endurance remain manual gates tracked in #20–22 and #28–29. Rust unit tests validate field rules, not every host callback; do not report them as DHT acceptance.
