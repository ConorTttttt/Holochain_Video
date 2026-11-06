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

## Acceptance checklist
- [ ] npm dependency installation and TypeScript/Vite build pass on CI.
- [ ] Synthetic MP4 and both HLS renditions play in Windows Electron, Chrome and Edge.
- [ ] Player doesn't hang after 50 seeks or 20 source switches.
- [ ] Audio remains continuous without repeatable crackles under healthy network conditions.
- [ ] Browser playback and Electron have the same essential controls.
- [ ] Diagnostics show correct nonnegative startup/seek/buffer metrics.
- [ ] CORS failures and unsupported codecs show an actionable error.
- [ ] Test results include CPU, OS, GPU, browser/Electron version and network profile.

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
- This first slice needs independent CI and hardware playback validation before merge.
