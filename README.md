# Holochain Video

Video-first project exploring a shared browser/Electron player, adaptive HLS on-demand playback, a separate Holochain MOQ live-video laboratory, and independent creator preparation.

## Current development branches (stacked drafts)

| Sprint | Focus | Pull request |
| --- | --- | --- |
| 1 | React/Electron MP4 + HLS playback foundation | [PR #1](https://github.com/ConorTttttt/Holochain_Video/pull/1) |
| 2 | VOD packaging, local resume and retry | [PR #2](https://github.com/ConorTttttt/Holochain_Video/pull/2) |
| 3 | Local MoQ/QUIC browser service and AV1 WebCodecs live-video lab | [PR #3](https://github.com/ConorTttttt/Holochain_Video/pull/3) |
| 4 | Creator Studio and local FFmpeg preparation pipeline | [PR #4](https://github.com/ConorTttttt/Holochain_Video/pull/4) |
| 5 | Local tus resumable creator uploads and quarantine receipts | [PR #5](https://github.com/ConorTttttt/Holochain_Video/pull/5) |
| 6 | Holochain agent-authored unreviewed video catalogue proposals | [PR #6](https://github.com/ConorTttttt/Holochain_Video/pull/6) |
| 7 | Independent rights reviewer governance and signed findings (no public playback) | [PR #7](https://github.com/ConorTttttt/Holochain_Video/pull/7) |
| **8** | **Core viewer home, explore, detail and watch preview** | [PR #8](https://github.com/ConorTttttt/Holochain_Video/pull/8) |

The user has reported **Sprints 1 and 2 working locally**. Sprint 3 real MoQ/QUIC streaming and Sprint 4 actual creator preparation on a user's device remain unvalidated. PRs are drafts and must be merged in dependency order.

## Sprint 8 — core viewer experience

The app now opens on **Discover**, a provisional viewer experience with a featured fixture, search/filterable demo cards, video detail pages and a watch view using the existing Video.js HLS/MP4 player. Browser hash navigation supports back/forward links. The old **Playback lab** remains available for playback diagnostics and regression testing.

All catalogue entries are **synthetic local test media**. This sprint does *not* expose quarantined creator videos, rights-review records, online purchases, licensed distribution, or public streaming. Artwork and viewer-specific styling are temporary; the user's separate Video design-principles decisions should replace them when available.

```bash
npm install
npm run demo:vod
npm run test:viewer
npm run build
npm run dev
```

Open http://127.0.0.1:5173 and navigate Home → Details → Watch. See [SPRINT-08.md](SPRINT-08.md) for acceptance, safety and current limitations.

## Sprint 7 — governed independent rights review

The video catalogue DNA now accepts **reviewer-authored immutable findings** only from an explicitly configured DNA-level allowlist. The allowlist is **empty by default**, so no review writes are permitted unless the DNA is intentionally configured before packaging. A review is not a legal licence, verified media package, public-playback grant or export file. The browser exposes a read-only inspector and authorised review form alongside catalogue proposals; see [SPRINT-07.md](SPRINT-07.md). Sprint 7 also repairs CI issues inherited from Sprint 6.

## Sprint 6 — Holochain-signed catalogue proposals

A separate Holochain 0.7 DNA provides agent-authored proposal records. Proposals are unreviewed public metadata, NOT approved or playable media. See [SPRINT-06.md](SPRINT-06.md) for hApp build/install/auth instructions. The Creator Studio now exports the upload receipt JSON that the Catalogue proposals tab can import. This requires a real installed Holochain conductor/app and an app-scoped auth token; no fake signature is generated offline.

## Sprint 5 — local resumable creator uploads

The Creator Studio now includes an **opt-in tus resumable upload laboratory**. To enable it on localhost (browser-only):

```bash
npm install
npm run demo:vod
npm run dev:ingest
```

Open http://127.0.0.1:5173 → **Creator Studio**, select a local video, enter valid distribution rights assertions, then click **Upload to local quarantine**. Pause/resume using the control; after a browser reload, select the same file again to resume.

Incoming media is stored under `creator-uploads/` **outside** `public/`. A completed upload receives a server SHA-256 receipt and remains unpublished. This is **not** a production-authenticated service, video catalogue, purchase file export, or live Holochain DNA integration.

For details, see [SPRINT-05.md](SPRINT-05.md) and [README-sprint5.md](README-sprint5.md).

## Sprint 4 quick start (historical branch)

With Node.js 22.12+, npm and FFmpeg installed:

```bash
npm install
npm run demo:vod
npm run dev
```

Open http://127.0.0.1:5173. Use **On-demand HLS** for VOD, **MOQ live lab** for the separate opt-in Rust bridge, or **Creator Studio** to preview a local video and export an unpublished metadata draft.

To prepare a video source that you own or are licensed to distribute, see [README-sprint4.md](README-sprint4.md) and [SPRINT-04.md](SPRINT-04.md). The generated package remains outside `public/`. **No production/public uploads, verified licences, purchases, offline exports or public publishing are implemented. Sprint 5 adds an opt-in local-only ingest lab.**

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
