# Sprint 2 quick start

Sprint 2 is built on top of the Sprint 1 playback laboratory.

1. Install Node 22.12+, npm and FFmpeg/FFprobe.
2. \`npm install\`
3. \`npm run demo:vod\` — generates test MP4 and two-rendition fMP4 HLS VOD package.
4. \`npm run test && npm run test:fixtures && npm run test:vod && npm run build\`
5. \`npm run dev\` — open \`http://127.0.0.1:5173\` (browser-first).
6. Select **Play packaged HLS**.
7. Optional: \`npx playwright install chromium && npm run test:browser\`.

The local Linux Electron problem remains a known issue from Sprint 1. This sprint does not attempt to fix it or claim working Windows playback.

## Creating multi-rendition HLS from a local file

\`npm run vod:package -- --input ./my-owned-video.mp4 --output ./public/my-vod\`

The script probes actual source height and generates variants up to the source height, with AAC audio when present. It does not publish automatically or protect confidential videos. Read SPRINT-02.md for scope, QA gates and detailed limitations.
