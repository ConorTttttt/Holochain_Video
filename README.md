# Holochain Video — Sprint 1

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
