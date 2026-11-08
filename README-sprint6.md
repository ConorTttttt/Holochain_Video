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

## Token compatibility fix for Holochain 0.7

The Holochain Admin API issues App API tokens as raw byte arrays, not text strings. The local authentication JSON stores this array as `token`; the browser accepts the file unchanged. A manually entered token must be the Base64 encoding of those same bytes, not a human-readable password.

By default Holochain App API tokens expire after 30 seconds and are single-use. The local development setup now issues an hour-long reusable token. To renew an **existing** catalogue agent without reinstalling the hApp or regenerating signing credentials, run:

```bash
npm run catalogue:renew -- --admin 65000 --input .local-catalogue-auth.json --output .local-catalogue-auth-renewed.json
```

This requires the original private signing-grant file (mode 0600) and the already running local Holochain Admin API. The output is a **new** secret file with the same agent and signing credentials and a refreshed one-hour App API token. Import only the renewed file into the left-hand authentication selector; never share or commit either JSON file.
