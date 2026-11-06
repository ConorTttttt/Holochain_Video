# Sprint 6: Signed Holochain catalogue proposals

Sprint 6 introduces a separate Holochain 0.7 DNA (`dna/video_catalogue/`) for **agent-authored, immutable and unreviewed metadata proposals**. It does not publish publicly playable videos, release quarantined uploads or verify distribution rights.

Quick check:

```bash
npm install
npm run demo:vod
npm run test
npm run build
npm run dev
```

Open http://127.0.0.1:5173 → **Catalogue proposals**. Without a Holochain conductor and app-scoped signing authorisation the submit button stays disabled.

To actually submit, build the video catalogue DNA with Rust, use Holochain 0.7 `hc` to bundle/install the hApp, connect via a local App API with valid token and conductor-authorised signing credentials. In Creator Studio use `npm run dev:ingest` to upload a test video, download the receipt, then import it in the Catalogue proposals tab.

**Read [SPRINT-06.md](SPRINT-06.md) first** for the signing bootstrap caveat, DHT public-metadata implications and step-by-step manual acceptance gates. Sprints 1–5 are preserved in the stacked branch, and no changes are made to the separate MOQ or Music repositories.
