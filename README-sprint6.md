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

For local developer setup with a Holochain 0.7 Admin API and built hApp, run:

```bash
npm run catalogue:setup -- --admin 65000 --app 65001 --happ dna/video_catalogue/workdir/video_catalogue.happ --output .local-catalogue-auth.json
```

The resulting `.local-catalogue-auth.json` contains **secret signing credentials**, has restrictive filesystem permissions and is ignored by git. Do not share it. Import it using the Catalogue proposals tab's dedicated local file picker, then connect. The Admin API is never exposed to the browser.

The frontend CSP permits the default Holochain App API at `ws://127.0.0.1:65001` only. Run the development setup with `--app 65001`; changing the port requires a deliberate matching CSP update. Metadata proposals are public on the DHT, so use synthetic titles and descriptions during tests.
