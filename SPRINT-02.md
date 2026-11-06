# Sprint 02 — VOD quality and resumable playback

## Delivery basis
Sprint 1 is still a draft. This branch starts from sprint-1/player-foundation; the Sprint 2 PR should be reviewed against Sprint 1, then retargeted to main after Sprint 1 merges.

## Goal
Make on-demand playback easier to evaluate and recover: repeatable fMP4 HLS packaging from owned local videos, persistent resume for known non-sensitive test title IDs, reload/retry UI and automated real-browser smoke checks.

## Implemented code (needs CI and on-device verification)
- VOD packaging command uses FFprobe + FFmpeg to choose 180p/360p/720p/1080p renditions without upscaling. One aligned, 4-second fMP4 HLS segment ladder, H.264/AAC.
- Packaged VOD demo assembled from the synthetic Sprint 1 360p test source, producing 180p+360p variants (not a long film).
- Player keeps resume positions locally **only for explicit demo IDs**, without storing URL tokens or local paths. Resume positions expire and are cleared on completion.
- Retry source and start-over controls; online/offline notification; copyable URL-free playback diagnostic snapshot.
- Chromium browser tests for MP4 metadata, packaged HLS metadata and resume. Chrome/Edge on-device tests remain required.
- All changes remain video-specific; music, general media-core and MoQ are untouched.

## Reproduce locally (Linux or Windows, with Node 22+ and FFmpeg)

\`\`\`bash
git fetch origin sprint-2/vod-quality:refs/remotes/origin/sprint-2/vod-quality
git switch --track -c sprint-2/vod-quality origin/sprint-2/vod-quality
npm install
npm run demo:vod
npm run test
npm run test:fixtures
npm run test:vod
npm run build
npm run dev
\`\`\`

Open http://127.0.0.1:5173 and choose **Play packaged HLS** or **Play demo MP4**. To run browser smoke tests, install Playwright's Chromium binary using \`npx playwright install chromium\` and run \`npm run test:browser\`. On Linux, Playwright may need extra OS packages (\`npx playwright install --with-deps chromium\`).

## How to package your own legally owned source
\`\`\`bash
npm run vod:package -- --input /path/to/owned-video.mp4 --output public/my-vod
\`\`\`

Then use \`http://127.0.0.1:5173/my-vod/master.m3u8\` in the URL field (HLS). **Everything under public is served by the dev server; do not place private or copyrighted content there without appropriate rights.** This is a local development utility, not a production upload or publishing service.

## QA gate for this sprint

- [ ] CI packaging, unit and browser smoke checks green.
- [ ] Real Chrome and Edge both play the 360p packaged HLS and demo MP4 with clear audio.
- [ ] 50 repeated seeks across a 60+ minute licensed 1080p asset, no freezes.
- [ ] 20 HLS/MP4/local source changes, with stable memory and clean teardown.
- [ ] Resume works after a reload for known IDs and clears after finishing.
- [ ] Retry after network interruption recovers without creating orphaned players.
- [ ] HLS Auto quality and manual selection work; changing quality does not cause sustained rebuffering.
- [ ] QoE metrics are captured in real hardware tests, not inferred from CI.
- [ ] Electron-on-Linux investigation stays open and does not block web testing.

## Scope explicitly deferred
Electron Linux launch fix, commercial DRM, payments, offline purchases, creator upload flow, Holochain DNA/entitlements, real MOQ integration, peer-assisted segment delivery. These remain architectural product requirements for later sprints.
