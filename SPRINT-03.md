# Sprint 03 — Holochain MOQ live-video integration (development spike)

## Important status
Sprint 1 (PR #1) and Sprint 2 (PR #2) are merged to `main`; PR #3 targets `main`. **Do not claim production MoQ streaming based on passing CI**: CI uses a mock Rust-compatible local API for controller/proxy and JavaScript tests for WebCodecs state. A separate two-conductor, real-MoQ Chrome test succeeded on the **combined PR #10 frontend + Rust watch-ownership backend**, not the original PR #3 frontend alone.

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

```bash
# From the separate holochain-moq repository with Holochain tooling installed
hc sandbox generate dna/workdir/moq_directory.happ -a moq_directory -n 2 network mem
hc sandbox run --all -p <PORT_A> -p <PORT_B>

# In another terminal, after building the screenshare binary:
./target/release/screenshare --admin 127.0.0.1:<ADMIN_A> share --source synthetic

# In another terminal, after building the app-web binary:
cargo run -p holochain-moq-app-web -- --admin 127.0.0.1:<ADMIN_B> --app-id moq_directory
```

**Do not start two app-web services on port 4480 at once.** This is an upstream manual test reference, not a guarantee that your Holochain sandbox is configured.

Then, from the **Holochain Video** clone on Sprint 3:

```bash
npm install
npm run demo:vod
npm run dev:moq
```

Open http://127.0.0.1:5173 and click **MOQ live lab**. A discovered session is listed by Rust, not fabricated by the frontend. Click **Watch via MoQ**. Video is rendered through WebCodecs, separate from the HLS <video> element; this is not MoQ carried over HLS.

For desktop development *only*, `npm run dev:desktop:moq` uses the same opt-in Vite bridge. If Electron still fails on Linux, stay in the browser; do not relax its sandbox.

## Testing without a conductor
```bash
npm install
npm run test
npm run demo:vod
npm run build
npx playwright install chromium
npm run test:live-ui
```

The automated live-ui test starts a **test-only** mock on 127.0.0.1:4480, Vite on 127.0.0.1:5173 and proves discovery, HTTP Origin rewriting, WebSocket handshake and join/leave control. The mock serves **no real video**. Run it only with both ports free.

## Architecture boundaries and security
- No change to [holochain-moq](https://github.com/ConorTttttt/holochain-moq) source is needed for the first integration.
- Electron production and public web deployments are NOT connected to the local unauthenticated Rust service; they require a separately designed authenticated gateway/origin and permission model.
- The local development proxy is disabled without `HOLO_MOQ_DEV_BRIDGE=1` (set by `npm run dev:moq`).
- Vite binds only 127.0.0.1; development Host and POST Origin checks must pass; the proxy rewrites Origin to match the Rust loopback authority. WebSocket upgrades require a same-origin Host and Origin.
- Existing Rust app-web controls are singleton: the frontend must not stop another local client's watch; it only stops a watch it initiated. Closing the tab triggers best-effort stop, with upstream Rust's abandoned-watch watchdog providing fallback.
- A publisher's private session can be discovered without being authorised. Only Rust's admission policy decides if the watch is allowed.
- Browser frame decoder enforces a maximum 4 MiB envelope and safe timestamp, drops stale epoch frames and closes decoded VideoFrame objects.
- When real audio is eventually added, it must use the upstream AV sync clock model; canvas alone cannot meet audiovisual quality targets.

## Acceptance and future work
- [x] Source-level local service API audit and protocol mapping.
- [x] Independent live tab, source parser and decoder with explicit stop/reconnect epoch logic.
- [x] Opt-in localhost proxy, HTTP and WebSocket controls.
- [x] Node unit tests (24/24 locally on PR #3), fixture/VOD package tests (1/1 each), TypeScript/Vite build and mock-controller Chromium CI verified on the PR #3 branch.
- [x] Real two-conductor Holochain discovery → synthetic AV1 publisher → MoQ/QUIC → Rust app-web → Chrome WebCodecs playback reported working **with downstream PR #10 and the corresponding updated Rust backend** (2026-11-08). This **does not** verify standalone PR #3 compatibility against that newer Rust API; Electron live decoding remains untested.
- [ ] Validate 10 minutes of continuous real live video, 5 publisher reconnects, private-session denied admission, browser close/watch cleanup, no duplicated WebSockets.
- [ ] Add real audio via upstream audio transport/browser decoder with measured AV sync.
- [ ] Production-authenticated gateway design, browser capabilities and HTTPS/WSS security review.
- [x] Sprint 1 Linux Electron launch/fullscreen issue was resolved; Sprint 3 live-MoQ Electron playback is separately untested.

## Real-browser integration finding — 2026-11-08
- **Environment:** separate Holochain conductor ports `4601` (publisher) and `4602` (viewer), Rust app-web controller `127.0.0.1:4480`, synthetic public session `Sprint 3 live video test`, browser development bridge `5178`. The watch-ownership-compatible **Holochain Video PR #10 frontend** was used because the Rust backend uses watch ID/token enforcement absent from the original PR #3 API client.
- **Holochain discovery:** Rust `GET /api/sessions` exposed the live session advertised by the publisher conductor. This was a real conductor/DHT test, not the mocked CI controller.
- **Rust media diagnostics:** one real watch reported 293 AV1 objects received, 59 keyframes received, 67 objects forwarded and 226 queue drops. Another bounded timing window recorded 512 forwarded objects, of which 102 were keyframes. These are separate samples and are **not** a stable playback-performance benchmark; investigate queue loss under load.
- **Firefox trial:** video canvas remained black, with received-frame counter increasing and zero decoded/displayed. A diagnostic shim intercepted 29 keyframe decode calls and logged 28 asynchronous WebCodecs errors: `The given encoding is not supported.` This is a tested browser limitation in this environment, not proof that the Rust publisher omitted keyframes.
- **Chrome trial:** user confirmed real live synthetic video playback works using the PR #10 frontend. Exact Chrome FPS and frame counters were not supplied, so sustained AV1 quality targets remain unverified.
- **Watch cleanup:** after leaving, Rust `GET /api/state` returned `state: ready` and `watch: null`; do not infer untested multi-tab/abandoned-watch safety from this normal leave alone.
- **Still open:** ≥10-minute continuous live run, repeated publisher reconnections, private-session denial and multi-client ownership checks on this exact environment; live audio; Firefox decoding; Sprint 3 Electron/WebCodecs acceptance; production authenticated gateway and network exposure review.
- **Integration dependency:** merge or coordinate Holochain Video PRs #9 and #10 with the Rust watch-ownership PR #1; the early PR #3 client calls the now-removed unscoped `POST /api/watch/stop`, so it must not be described as independently compatible with the updated backend.
