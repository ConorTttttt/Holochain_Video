# Sprint 03 — Holochain MOQ live-video integration (development spike)

## Important status
Built atop **Sprint 2**, which itself builds on unmerged Sprint 1. Draft PR #3 should target **sprint-2/vod-quality** until #2 merges. **Do not claim production MoQ streaming based on passing CI**: CI uses a mock Rust-compatible local API for controller/proxy and JavaScript unit tests for WebCodecs frame state. A real Holochain conductor, MoQ/QUIC publisher and AV1 WebCodecs browser must still be tested together.

## Findings from the existing holochain-moq repository
- Rust crate: [crates/app-web](https://github.com/ConorTttttt/holochain-moq/tree/main/crates/app-web).
- The Rust service owns Holochain session discovery, admission, expiry, peer connection, MoQ/QUIC transport, and reconnect. We reuse its existing API rather than inventing another transport.
- The browser presentation API has GET /api/state, GET /api/sessions, POST /api/watch, POST /api/watch/stop, and WS /api/watch/video.
- The video feed consists of real AV1 access units with a small binary presentation envelope: 0x01 media (14-byte header, epoch, ms timestamp, key/delta flag), and 0x02 epoch-started (5-byte message).
- Chromium WebCodecs AV1 is documented as working in upstream; Firefox support is not established.
- **Current app-web feed is video-only.** No audio stream currently arrives in this WebSocket.
- Rust app-web controls are **unauthenticated** and designed for loopback only. Its Rust HostPolicy refuses Origin/Host mismatches; the development proxy rewrites only verified local origins.

## What Sprint 3 implements
- An independent **MOQ live lab tab** alongside the unchanged VOD/HLS player.
- An **opt-in local Vite development bridge**, disabled for ordinary npm run dev and production builds.
- Live session discovery and join/leave wired to the existing Rust API.
- Native AV1 WebCodecs canvas decoder using the upstream Rust WebSocket framing, initial keyframe gate, epoch resets, old-epoch discard, decoder-error reset and bounded latest-frame rendering.
- Live diagnostics: received/decoded/displayed/dropped frames, decoder errors, epoch, visible stalled status.
- Unit tests for protocol messages, route policy and decoder lifecycle.
- Headless browser tests with a **mock** Rust-compatible controller that checks Origin/Host and WebSocket forwarding. The mock carries no QUIC or AV1 video; results are never reported as real streaming success.

## Required conditions for a real live demonstration
You need the **existing** holochain-moq project checked out separately, a working Holochain conductor with the moq_directory hApp installed, the Rust app-web binary (listening on 127.0.0.1:4480), and a valid publisher stream.

Upstream's documented Linux smoke-test method (adapt ports to your setup):

\`\`\`bash
# From the separate holochain-moq repository with Holochain tooling installed
hc sandbox generate dna/workdir/moq_directory.happ -a moq_directory -n 2 network mem
hc sandbox run --all -p <PORT_A> -p <PORT_B>

# In another terminal, after building the screenshare binary:
./target/release/screenshare --admin 127.0.0.1:<ADMIN_A> share --source synthetic

# In another terminal, after building the app-web binary:
cargo run -p holochain-moq-app-web -- --admin 127.0.0.1:<ADMIN_B> --app-id moq_directory
\`\`\`

**Do not start two app-web services on port 4480 at once.** This is an upstream manual test reference, not a guarantee that your Holochain sandbox is configured.

Then, from the **Holochain Video** clone on Sprint 3:

\`\`\`bash
npm install
npm run demo:vod
npm run dev:moq
\`\`\`

Open http://127.0.0.1:5173 and click **MOQ live lab**. A discovered session is listed by Rust, not fabricated by the frontend. Click **Watch via MoQ**. Video is rendered through WebCodecs, separate from the HLS <video> element; this is not MoQ carried over HLS.

For desktop development *only*, \`npm run dev:desktop:moq\` uses the same opt-in Vite bridge. If Electron still fails on Linux, stay in the browser; do not relax its sandbox.

## Testing without a conductor
\`\`\`bash
npm install
npm run test
npm run demo:vod
npm run build
npx playwright install chromium
npm run test:live-ui
\`\`\`

The automated live-ui test starts a **test-only** mock on 127.0.0.1:4480, Vite on 127.0.0.1:5173 and proves discovery, HTTP Origin rewriting, WebSocket handshake and join/leave control. The mock serves **no real video**. Run it only with both ports free.

## Architecture boundaries and security
- No change to [holochain-moq](https://github.com/ConorTttttt/holochain-moq) source is needed for the first integration.
- Electron production and public web deployments are NOT connected to the local unauthenticated Rust service; they require a separately designed authenticated gateway/origin and permission model.
- The local development proxy is disabled without \`HOLO_MOQ_DEV_BRIDGE=1\` (set by \`npm run dev:moq\`).
- Vite binds only 127.0.0.1; development Host and POST Origin checks must pass; the proxy rewrites Origin to match the Rust loopback authority. WebSocket upgrades require a same-origin Host and Origin.
- Existing Rust app-web controls are singleton: the frontend must not stop another local client's watch; it only stops a watch it initiated. Closing the tab triggers best-effort stop, with upstream Rust's abandoned-watch watchdog providing fallback.
- A publisher's private session can be discovered without being authorised. Only Rust's admission policy decides if the watch is allowed.
- Browser frame decoder enforces a maximum 4 MiB envelope and safe timestamp, drops stale epoch frames and closes decoded VideoFrame objects.
- When real audio is eventually added, it must use the upstream AV sync clock model; canvas alone cannot meet audiovisual quality targets.

## Acceptance and future work
- [x] Source-level local service API audit and protocol mapping.
- [x] Independent live tab, source parser and decoder with explicit stop/reconnect epoch logic.
- [x] Opt-in localhost proxy, HTTP and WebSocket controls.
- [ ] Node unit tests, TypeScript/Vite, VOD regression and mock-controller Chromium CI verified.
- [ ] Run real Holochain / MoQ/QUIC synthetic publisher → Chrome / Electron WebCodecs canvas. This is a **manual integration gate**.
- [ ] Validate 10 minutes of continuous real live video, 5 publisher reconnects, private-session denied admission, browser close/watch cleanup, no duplicated WebSockets.
- [ ] Add real audio via upstream audio transport/browser decoder with measured AV sync.
- [ ] Production-authenticated gateway design, browser capabilities and HTTPS/WSS security review.
- [ ] Retain the separate known Linux Electron launch failure for later troubleshooting.
