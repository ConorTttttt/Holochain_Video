# Sprint 01 — video-first playback laboratory

## Goal
Prove video playback on browser and Electron using one frontend, HLS and MP4, with enough telemetry to diagnose seeking, buffering, audio problems and source switching.

## In scope
- Shared React/TypeScript renderer and secure Electron host.
- Video.js 10 / HLS adapter integration, MP4 and locally selected video.
- FFmpeg test-media generator with a multi-rendition HLS playlist.
- Playback startup, stall, seek, buffer, dropped-frame and error diagnostics.
- Automated tests and build workflow.
- Manual validation on Windows and major browsers.

## Deferred
Holochain DNA, music integration, payments, subscriptions, DRM, creator ingestion, offline purchase-key grants, decentralised storage, peer segment sharing and MoQ live adapter. The MoQ spike begins after browser/Electron playback baselines are measured.

## Acceptance checklist — reviewed 2026-11-08
- [x] Dependencies install locally; unit tests (9/9), fixture smoke test (1/1), TypeScript and Vite build pass locally and GitHub Actions passes both checks for the fullscreen-fix revision `b10bbbc`.
- [x] Generated MP4 and HLS fixtures; manual MP4/HLS playback works in Firefox and Linux Electron. Individual HLS rendition playback is not separately certified.
- [x] Player remains usable after 50 seeks and 20 source switches in manual testing.
- [x] Fullscreen works in Firefox and Linux Electron using the player UI and keyboard. Electron explicitly allows fullscreen for the trusted application origin while denying unrelated permissions.
- [x] QoE startup/waiting/seek/buffering metrics have passing unit tests; full hardware/performance measurement is not asserted.
- [ ] Windows 10/11 Electron playback, controls and fullscreen — explicitly deferred; required before any claim of Windows support.
- [ ] Chrome/Edge-specific playback and controls — not yet tested.
- [ ] ≥60-minute 1080p A/V, crackle/rebuffer and memory endurance tests — explicitly deferred.
- [ ] Browser CORS/unsupported-codec negative-path checks and detailed CPU/GPU/version/network-profile evidence — not yet recorded.

## Manual validation matrix
1. Open demo MP4; pause, resume, seek 50x, fullscreen on/off.
2. Open demo HLS; inspect quality menu and seek to multiple positions.
3. Switch HLS → MP4 → a local video 20x; inspect GPU memory / process count.
4. Throttle network to Fast 3G and offline in browser tools; log stalls and recovery.
5. Test 1080p30 H.264/AAC real legally owned media for ≥60 minutes.
6. Repeat in Electron on real Windows 10/11 and Chrome/Edge.
7. Confirm blocked navigation, sandboxing, no Node APIs in the renderer.

## Measured targets (not claims)
- Baseline median startup ≤2s under local healthy network.
- Baseline p95 seeking completion ≤2s, measured over ≥50 seeks.
- Less than 1% rebuffering over a 60-minute healthy-network run.
- Steady A/V offset target within ±80ms (requires external validation harness).
- No unbounded increase in memory or orphaned playback tasks.

## Practical limitations
- Browser decode support depends on the OS/browser/codec; MKV and MOV may be unsupported.
- Media URLs may be HTTPS, or HTTP from localhost for development only.
- Synthetic local fixtures are too short and low-resolution for 1080p quality assertions.
- CI and Firefox/Linux Electron playback have been validated. Windows, Chrome/Edge, long-duration endurance and detailed hardware profiling remain outstanding; Sprint 1 may be accepted as a Linux/browser foundation without claiming those untested platforms.

## Test record and deferred scope — 2026-11-08
- **CI:** Two `web-and-fixtures` GitHub Actions checks passed for `b10bbbc` (Electron fullscreen permission fix). The documentation commit and later branch updates require their own subsequent checks.
- **Local commands:** `npm install`, `npm run fixtures`, `npm run test` (9 passed), `npm run test:fixtures` (1 passed), and `npm run build` (TypeScript/Vite passed).
- **Manual platforms:** Firefox web application and Linux Electron tested with demo MP4, HLS and local media. Fullscreen works using the player button, **F** and **Esc**, including Electron following the trusted-origin permission-handler fix. Fifty seeks and twenty source switches completed without reported hangs.
- **Known non-blocking build note:** Vite warns that a generated JavaScript chunk exceeds 500 kB; compilation succeeds. Electron emitted VA-API/Vulkan platform warnings during testing; no resulting playback failure was reported.
- **Explicitly deferred by project decision:** Windows Electron validation, Chrome/Edge-specific testing, and the ≥60-minute endurance run. These remain future release gates, not passed acceptance items. Detailed CPU/GPU, network profile, and browser negative-path evidence also remains outstanding.
- **Scope of acceptance:** The Sprint 1 review applies to the validated Linux/Firefox playback foundation only. Do not describe Windows support, long-duration stability, or hardware performance targets as verified.
