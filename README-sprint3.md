# Sprint 3 — Holochain MOQ live video quick start

Work is on \`sprint-3/moq-live-lab\`; Sprint 2 remains independent while you validate it.

A new **MOQ live lab** tab integrates with the existing Rust [holochain-moq app-web](https://github.com/ConorTttttt/holochain-moq/tree/main/crates/app-web), **not** with a simulated in-browser MoQ protocol. Rust owns real MoQ/QUIC and Holochain discovery. This integration currently decodes **video only** from the established Rust browser WebSocket using WebCodecs/AV1.

## Existing repo: fetch sprint 3 without recloning
\`\`\`bash
git fetch origin sprint-3/moq-live-lab:refs/remotes/origin/sprint-3/moq-live-lab
git switch --track -c sprint-3/moq-live-lab origin/sprint-3/moq-live-lab
npm install
npm run demo:vod
npm run test
npm run build
npm run dev
\`\`\`
Ordinary \`npm run dev\` shows the live tab in **bridge disabled** mode and the VOD player still works.

## Opt-in local MoQ service
With the separate Rust \`holochain-moq-app-web\` process running on 127.0.0.1:4480 and a real conductor + synthetic publisher:

\`\`\`bash
npm run dev:moq
\`\`\`

Open http://127.0.0.1:5173 → **MOQ live lab** → Watch a session.

No MoQ service yet? Test the UI/controller proxy **without real video**:

\`\`\`bash
npx playwright install chromium
npm run test:live-ui
\`\`\`

This test starts a mock Rust-compatible controller on port 4480 and proves the proxy/API/WebSocket interaction. It does NOT test real transport or AV1 playback.

For the complete real-Rust setup and acceptance gates see [SPRINT-03.md](./SPRINT-03.md). Stock production Vite build and Windows installer do **not** expose the local unauthenticated controller.

**Known limitations:** video-only live feed, Chrome/Chromium WebCodecs target, no production authenticated gateway, no browser-to-MoQ WebTransport direct link, Linux Electron launch still unresolved.
