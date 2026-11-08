# Holochain Video

Video-first project exploring a shared browser/Electron player, adaptive HLS on-demand playback, a separate Holochain MOQ live-video laboratory, and independent creator preparation.

## Sprint 4 creator preparation and integrated video foundation

| Sprint | Focus | Pull request |
| --- | --- | --- |
| 1 | React/Electron MP4 + HLS playback foundation | [PR #1](https://github.com/ConorTttttt/Holochain_Video/pull/1) |
| 2 | VOD packaging, local resume and retry | [PR #2](https://github.com/ConorTttttt/Holochain_Video/pull/2) |
| 3 | Local MoQ/QUIC browser service and AV1 WebCodecs live-video lab | [PR #3](https://github.com/ConorTttttt/Holochain_Video/pull/3) |
| **4** | **Creator Studio and local FFmpeg preparation pipeline** | [PR #4](https://github.com/ConorTttttt/Holochain_Video/pull/4) |

Sprints 1–3 are merged into `main`. Chrome MoQ/QUIC video playback, leave/rejoin and tab-close cleanup passed the user's manual tests. Sprint 4 adds an unpublished local creator workflow; on-device Creator Studio acceptance and production rights verification remain separate gates.

## Sprint 4 quick start (current branch)

With Node.js 22.12+, npm and FFmpeg installed:

```bash
npm install
npm run demo:vod
npm run dev
```

Open http://127.0.0.1:5173. Use **On-demand HLS** for VOD, **MOQ live lab** for the separate opt-in Rust bridge, or **Creator Studio** to preview a local video and export an unpublished metadata draft.

To prepare a video source that you own or are licensed to distribute, see [README-sprint4.md](README-sprint4.md) and [SPRINT-04.md](SPRINT-04.md). The generated package remains outside `public/`. **No uploads, verified licences, purchases, offline exports or public publishing are implemented.**

Other milestones: [Sprint 3](SPRINT-03.md) · [Sprint 2](SPRINT-02.md) · [Sprint 1](SPRINT-01.md).

---

## Original Sprint 1 implementation notes (historical)

A video-first experimental project for one shared **Windows Electron + web** frontend. Playback reliability comes before music integration, monetisation or distributed storage.

## What exists on this branch

- Video.js 10 React player with a dedicated HLS.js-backed media adapter
- Native MP4/web playback, local file selection using browser blob URLs
- Electron desktop shell and web app using the **same** renderer
- Source selection, subtitle fixture, fullscreen/quality controls supplied by Video.js
- Basic playback metrics: startup, stalls, seeking, buffered seconds, dropped frames and errors
- Synthetic FFmpeg-generated HLS variants and MP4 with no bundled third-party film
- Unit tests for source URL validation and QoE accounting, plus an HLS fixture smoke test

**Not implemented:** Holochain DNA integration, creator uploading, commercial distribution, payments, entitlement enforcement, offline exports, MoQ playback adapter, Windows installer, DRM or production hosting. This branch is a first implementation slice, not a streaming service release.

## Prerequisites

Node.js 22.12+ (or a newer supported version), npm, and FFmpeg with H.264/AAC encoders to generate demo media.

## Start the browser app

    npm install
    npm run fixtures
    npm run test
    npm run test:fixtures
    npm run dev

Open http://127.0.0.1:5173/. Try **Play demo HLS** and **Play demo MP4**. Use **Open local video** for your own MP4 or WebM file. Remote streams must be HTTPS and configured for cross-origin access.

## Start Electron

    npm run dev:desktop

The Electron renderer uses the exact same React app. For a built production-style run:

    npm run start:desktop

There is not yet a signed Windows .exe installer. Installing dependencies and the Electron binary requires npm network access.

## Build and smoke test

    npm run build

The demo uses 12 seconds of generated test pattern with a tone and two HLS video sizes, 640×360 and 320×180; it does **not** claim to be a 1080p performance benchmark. Larger real media must be tested separately.

## Security and privacy

- No remote content is allowed to navigate the Electron application renderer.
- Node integration is disabled, renderer sandboxing and context isolation are enabled.
- No renderer IPC or filesystem bridge exists; local file selection uses a browser-managed object URL.
- A restrictive baseline CSP is applied. No DRM or remote-key handling exists.
- QoE metrics remain in the current page's memory and are not uploaded.
- This sprint deliberately does not modify Holochain Music or Holochain MOQ.

## Scope and delivery gates

See SPRINT-01.md for milestones, manual Windows/browser test matrix, known limitations and acceptance targets. The first automated CI pass covers JS unit tests, FFmpeg output validation and TypeScript/Vite build. Manual playback tests and platform-specific packaging are separate gates.

## Technical decisions

- Adopt documented Video.js 10 React API rather than legacy Video.js 8.
- HLS.js-backed component for on-demand HLS, native video component for MP4.
- MoQ is planned as a distinct future live-video adapter, not a fake HLS proxy.
- Preserve an explicit source transport boundary; no shared music-core refactor in this sprint.
