# Sprint 02 — VOD quality and resumable playback

## Delivery basis
Sprint 1 (PR #1) was merged into `main`; this Sprint 2 PR targets `main` and inherits the Linux Electron fullscreen permission fix.

## Goal
Improve on-demand video playback and recovery with FFmpeg VOD packaging, opaque-ID playback resume, retry/start-over UI, URL-free diagnostics and browser smoke tests.

## Implemented
- FFprobe + FFmpeg VOD packaging for H.264/AAC fMP4 HLS with aligned 4-second segments and a source-height-aware 180p/360p/720p/1080p rendition ladder (no upscaling).
- Packaged short 360p synthetic demo produces 180p and 360p renditions. It does not validate full-length 1080p performance.
- Progress persisted only for explicitly designated opaque demo IDs, never signed URLs or file paths; expired or completed progress is cleared.
- Retry source, Start over, connection status and privacy-aware diagnostic snapshot.
- Playwright Chromium smoke tests covering MP4/HLS load, resume, playback progression, seeking and source switching.
- No music application, Holochain DNA, payment, DRM or MoQ transport changes.

## Acceptance record — 2026-11-08
- [x] GitHub Actions checks on code revision `53b438a` passed (5/5 checks, including VOD packaging/unit and Chromium smoke jobs). Documentation follow-up requires CI recheck.
- [x] Local VOD demo generation, tests, TypeScript and production Vite build completed successfully in the Sprint 2 review.
- [x] Playwright Chromium browser suite passed **4/4 tests**, including actual decode/playback advancement.
- [x] Browser manual testing on the Sprint 2 app: packaged HLS playback, playback resume after reselect/reload, Start over, Retry source and Copy diagnostic snapshot.
- [x] Linux Electron launched after configuring the trusted local Electron SUID sandbox helper; packaged HLS, resume/start-over, retry, fullscreen (button/F/Esc) and MP4/HLS switching reported working.
- [x] Diagnostic snapshot contained playback measurements without source URLs, local paths or access tokens. Sample ended HLS clip (12.094s): startup 8955 ms, 2 stalls totalling 21 ms, 2 seeks, seek p95 35 ms, 8 dropped frames, 0 errors. This is a single short-clip measurement, **not** a reliable startup or sustained QoE benchmark.
- [ ] Real-device Chrome/Edge and Windows Electron acceptance — explicitly deferred; no Windows support claim.
- [ ] >=60-minute licensed 1080p endurance, 50 repeated seeks on that asset, memory profiling and persistent A/V quality validation — explicitly deferred.
- [ ] Long interruption/reconnection test proving no orphaned players; HLS manual quality switching without sustained buffering — still unverified.
- [ ] Repeated startup measurements, realistic network throttling and detailed CPU/GPU/browser-profile evidence — still unverified.
- [ ] Detailed verification that stored resume entries are cleared upon natural video completion in a real browser session — unit-covered, not separately manually certified.

## Review decision and limitations
- Sprint 2 is reviewable as a **Linux Electron + browser VOD foundation**, not a Windows-validated or production-ready streamer.
- The longer-duration, Windows and Chrome/Edge gates are deferred by project decision; revisit before release. The 8955 ms sample startup exceeds the provisional 2s lab target and deserves repeated measurements before a performance claim.
- The Linux sandbox helper issue was an installation/configuration issue in the separate worktree, not a source-code regression. Do not disable Electron's sandbox; package a correctly protected helper for production Linux deployments.
- Bundled JavaScript triggered Vite's >500 kB advisory; the build completed.

## Reproduce locally (Node 22+, FFmpeg/FFprobe)
```bash
git fetch origin
git worktree add --detach /mnt/holochain/hv-pr2-review origin/sprint-2/vod-quality
cd /mnt/holochain/hv-pr2-review
npm install
npm run demo:vod
npm run test
npm run test:fixtures
npm run test:vod
npm run build
npm run dev
```

The default dev server uses http://127.0.0.1:5173. If that port is occupied, use `npm run dev -- --port 5177 --strictPort` and a Playwright config that points **both** `baseURL` and `webServer.url` to port 5177; never reuse an unrelated development server. Install the browser binary with `npx playwright install chromium`, then run `npm run test:browser`.

## Packaging a legally owned local video
```bash
npm run vod:package -- --input /path/to/owned-video.mp4 --output public/my-vod
```

Open the generated `/my-vod/master.m3u8` manifest in the player. Files placed in `public/` are served by the development server; do not place private or unauthorized content there. This script is not a production ingestion, access-control or entitlement service.

## Scope deferred beyond Sprint 2
Commercial DRM, payments/subscriptions, offline purchases, creator ingestion, Holochain DNA/entitlements, real MoQ integration, peer delivery and Windows release validation remain separate future work.
