# Sprint 5 — resumable creator uploads

The Creator Studio now supports a local-only, opt-in tus resumable upload service. Videos remain privately quarantined: no public upload hosting, verified licensing, automatic publishing or purchases.

With Node 22.12+ and FFmpeg:

```bash
npm install
npm run demo:vod
npm run dev:ingest
```

Visit http://127.0.0.1:5173 → Creator Studio. Select a local video, complete the rights declarations, and press Upload to local quarantine. Pause and resume as needed, or select the same file after a browser restart to continue.

Raw bytes are stored by default under ~/.local/share/holochain-video/creator-uploads/raw and SHA-256 quarantine receipts under ~/.local/share/holochain-video/creator-uploads/receipts, OUTSIDE the Vite-served repository. Override with HOLO_VIDEO_UPLOAD_HOME only to another private path outside the project root. No raw-file HTTP download route is provided.

Normal npm run dev leaves uploading disabled. Stop any existing server on port 5173 before starting npm run dev:ingest.

Tests:

```bash
npm run demo:vod
npm run test
npm run test:ingest
npm run build
npx playwright install chromium
npm run test:upload-ui
```

See [SPRINT-05.md](SPRINT-05.md) for protocol, security, and future authenticated Holochain publication requirements. Production use is explicitly out of scope.
