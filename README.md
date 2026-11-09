# Holochain Video

Experimental browser/Electron video development baseline, consolidating Sprints 1–8. The application stays at **0.6.0** during RC Sprint 1; this is not a production release.

| Capability | Implementation |
| --- | --- |
| Sprints 1–2 | Shared Video.js MP4/HLS player, local files, FFmpeg ABR packaging, captions, seek/resume/retry and QoE diagnostics |
| Sprint 3 and PRs #9–10 | Local Rust MoQ bridge, AV1 WebCodecs laboratory, watch-scoped tokens, cleanup and reconnect |
| Sprint 4 | Creator Studio, rights declarations, private local preparation and draft import/export |
| Sprint 5 | Local tus resumable ingest, private quarantine, SHA-256 receipts; no media GET |
| Sprint 6 and PRs #11–19 | Agent-authored proposals, byte-array tokens/renewal, native browser WebSocket, verified signed identity, strict WASM CSP, security audit tools and offline test guards |
| Sprint 7 / PR #7 | Immutable independent reviewer findings governed by DNA allowlist; default denies all reviewers |
| Sprint 8 / PR #8 | Synthetic Home, Explore/search, details and Watch; browser history, deep links, mobile and keyboard navigation |

```bash
npm ci
npm run demo:vod
npm run dev
```

Open http://127.0.0.1:5173. Discover uses only explicitly authorised synthetic fixtures. Playback, MoQ, Creator Studio and Catalogue laboratories remain available. Viewer colours, artwork and typography are provisional.

Uploads, receipts, proposals and review findings do **not** grant publication, public playback, purchases or exports. The ingest service is a loopback-only unauthenticated development tool. Untrusted media stays quarantined until a future audited processing and publication service exists.

Run `npm run ci:local` for the complete isolated regression report, or `npm run ci:local:quick` for development checks. See [local CI setup](docs/release/local-ci.md).

Read [architecture](docs/architecture.md), [development](docs/development.md), [testing](docs/testing.md), [RC roadmap](docs/release/v1.0.0-rc1-roadmap.md) and [consolidation report](docs/release/rc-sprint1-report.md). Historical SPRINT-01 through SPRINT-08 notes retain their original acceptance context; this documentation supersedes their integration status.

Holochain reviewer entry/link types and immutable properties change the DNA hash. Existing Sprint 6 cells are not upgraded in place: use a new experimental network or an explicitly designed migration. No conductor, credentials, grants or user uploads are changed by installing this source tree.

Chrome real MoQ and Linux playback evidence is recorded in historical sprint notes. Windows packaging, cross-platform endurance, live reviewer DHT validation and host security closure remain separate acceptance gates. No production publishing, payment, DRM or offline entitlement service is implemented.
