# Sprint 04 — Independent Creator Studio and local video preparation

## Current scope
Build a **local-only**, rights-aware preparation workflow for independent creators and properly licensed video. It is a technical milestone, **not an upload/publishing service**. The web/Electron React UI previews a local file and exports a reusable creator draft. The separate Node/FFmpeg command prepares an HLS adaptive stream and a poster image from that authorised local source.

**Integration:** Sprint 4 PR #4 is based on `main` after Sprints 1–3 merged. A merge-resolution commit retains the Sprint 3 Rust watch-token client and its regression tests.

**User result:** Chrome live MoQ playback, leave/rejoin, and tab-closure cleanup passed manually on the integrated Sprint 3 stack. Creator Studio manual testing of local source preview, JSON and packaging remains to be completed.

## Features

- **Creator Studio tab:** browser-only preview of local file with duration, resolution and file size. No remote upload; local file object URL is revoked on change/unmount.
- **Rights-aware draft:** title, creator display name, description; original or licensed work; non-sensitive licence reference required for licensed video; explicit distribution, streaming and transcoding assertions; optional offline-export permission.
- **Intended monetisation labels:** free, permanent-export purchase, rental, subscription. These remain non-operational *intent*, not offers or entitlements. Permanent-export intent is only accepted when offline-export permission is explicitly affirmed.
- **JSON draft import/export:** source paths, source bytes, auth tokens and file object URLs are NOT saved to the JSON. Rights claims remain **unverified** until an actual licensing process exists.
- **Video preparation CLI:** takes authorised local source + draft JSON, validates both, probes source with FFprobe, computes streaming SHA-256, produces H.264/AAC fMP4 HLS with the existing Sprint 2 packager, generates a poster, optionally copies a WebVTT captions file, and writes catalogue-draft.json.
- **Private-by-default output:** refuses any output under the Vite-served public/ directory, refuses overwriting a package and stages the build in a temporary sibling folder before renaming. On error, incomplete temporary output is removed.
- **Automated tests:** rights schema unit tests, FFmpeg end-to-end creator packaging smoke test, Playwright browser preview/draft export/rights and mobile navigation tests, plus regression jobs for existing Sprint 1–3 code.

## Local quick start (Linux, Node 22.12+, FFmpeg)

From your existing Holochain Video checkout:

```bash
git fetch origin sprint-4/creator-studio:refs/remotes/origin/sprint-4/creator-studio
git switch --track -c sprint-4/creator-studio origin/sprint-4/creator-studio
npm install
npm run demo:vod
npm run test
npm run test:creator
npm run build
npm run dev
```

Open http://127.0.0.1:5173. Choose **Creator Studio** in the sidebar (or mobile nav). Select a locally owned video, enter title/creator/rights, and choose **Download creator draft JSON**. This saves the *metadata only* to your browser's downloads; the file remains on your computer.

### Prepare a streaming package using the exported draft

Replace example paths with your own:

```bash
npm run creator:prepare -- \
  --input "/path/to/your-video.mp4" \
  --draft "$HOME/Downloads/holochain-video-creator-draft.json" \
  --output "creator-packages/my-video"
```

Optionally append `--captions /path/to/captions.vtt` to copy a valid WebVTT track into the package.

Expected output:

```text
creator-packages/my-video/
  catalogue-draft.json      # unpublished, unverified rights statement
  poster.jpg                # FFmpeg-generated image
  captions.vtt              # optional
  hls/
    master.m3u8
    rendition_*.m3u8
    rendition_*.m4s
    init_*.mp4
    package-metadata.json
```

Generated packages are **not served** by the Vite dev server. A creator preview uses the original local file; to validate the packaged HLS, use a deliberately created and access-controlled **local test origin** outside the scope of this sprint. Do not move licensed/private assets into public/ or upload them anywhere without verified permission.

### Automated browser test

```bash
npx playwright install chromium
npm run test:browser
```

The test suite includes short synthetic video and creator JSON workflow checks; it does not publish or buy anything.

## Acceptance gates

- [ ] CI: all unit tests, source probes, HLS generation, poster, checksum, caption and rights-error tests pass.
- [ ] CI: TypeScript/Vite build and Playwright Creator Studio tests pass.
- [ ] CI: existing VOD and local MoQ controller-mock regression tests pass.
- [ ] User checks local film preview, downloaded/imported JSON and local CLI package.
- [ ] Unlicensed/incomplete rights assertions are rejected before processing.
- [ ] Output is never placed inside public/; existing output is never silently replaced.
- [ ] Document actual media codec compatibility (browser preview versus FFmpeg probe).
- [ ] Set up truly resumable creator uploads (tus recommended), authenticated publisher identities and private object storage in a separate, later sprint.
- [ ] Add Holochain catalogue DNA for signed publication and verified rights references in later sprint.

## Explicit non-goals and risks

- No creator account or Holochain signature, no rights-holder verification, no upload endpoint, no publication, no public URLs, no permanent-purchase downloadable MP4, no rental/subscription access checks and no payment service.
- No DRM or promise to stop consumers copying exported decoded video.
- Content with exclusive territorial or offline limitations requires careful licensed contract review before distribution.
- Browser native preview may fail on MKV/MOV or unsupported codecs even when FFmpeg packaging can succeed.
- Existing upstream Holochain MOQ's live-video path is independent; Sprint 4 does not modify or assert success for it.
- On Linux, Electron launch remains an outstanding issue; the browser route can be tested independently.
