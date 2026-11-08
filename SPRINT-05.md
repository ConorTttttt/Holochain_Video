# Sprint 05 — Resumable Creator Uploads (Private Local Ingest)

## Goal and current status

Build a real interruption-tolerant upload path for the Sprint 4 Creator Studio. Sprints 1–4 are merged, and the Sprint 4 local FFmpeg creator-preparation smoke test passed on the user's Linux machine. Sprint 5 is an opt-in local-only tus ingest lab; full manual pause/restart acceptance remains to be performed. This sprint DOES NOT publish media or rights to Holochain.

## Technical choices

- Use official @tus/server 2.4.7 with @tus/file-store 2.1.2 and tus-js-client 4.3.1, not a homegrown wire protocol.
- Opt-in local development command: npm run dev:ingest. The normal npm run dev keeps upload integration disabled.
- Vite binds 127.0.0.1:5173; Node tus service binds 127.0.0.1:4785. The Vite dev proxy is same-origin and guarded.
- Store files outside the entire Vite project root, by default under ~/.local/share/holochain-video/creator-uploads/raw; symlink aliases pointing back inside the project are rejected. Upload IDs are random and uploaded bytes have no GET route.
- Store checksummed quarantine receipts under creator-uploads/receipts. Rights remain unverified and publication is false.
- Limit source files to 2 GiB for this local development experiment.
- Upload-Metadata must contain a valid Sprint 4 creator draft with distribution, streaming and transcoding permissions, and only the filename/filetype/draft fields.
- In-progress files can resume across a service restart via tus HEAD offset checks. The client saves the previous upload URL only for the same selected file.
- Completed files are SHA-256 hashed on the server (this proves the stored bytes have that hash; no independent signed source hash exists).

## Security and limitations

- Localhost only; do not bind to LAN or put this behind a public reverse proxy.
- Host and Origin are checked for state-changing requests. No cookies or browser credentials.
- This is not a production authenticated upload service: local processes can access it, quotas are per-file only, and upload owners are not authenticated.
- A rights checkbox is NOT legal verification.
- No malware scanning, codec validation, playback publishing, automatic transcoding, agent signatures, Holochain catalogue DNA, paid rentals/subscriptions or permanent-purchase exports.
- No raw video bytes are stored in the public Holochain DHT.
- Private video still needs verified rights, owner authentication, isolation, retention/deletion and content scanning before any real hosting.

## Local test instructions

In the existing checkout, use these commands (explicit fetch needed if the initial clone was single-branch):

```bash
git fetch origin sprint-5/resumable-ingest:refs/remotes/origin/sprint-5/resumable-ingest
git switch --track -c sprint-5/resumable-ingest origin/sprint-5/resumable-ingest
npm install
npm run demo:vod
npm run test
npm run test:ingest
npm run build
npm run dev:ingest
```

If the branch exists already, use git switch sprint-5/resumable-ingest. If any prior Vite process runs on port 5173, stop it first.

Visit http://127.0.0.1:5173, open Creator Studio, select a video, fill title and creator fields and assert the relevant rights, then click Upload to local quarantine.

Try Pause upload, Resume / retry, and refreshing the page then choosing the same file again. Large legally owned samples are better for interruption testing than the 12-second synthetic video.

## Automated test matrix

```bash
npm run demo:vod
npm run test
npm run test:creator
npm run test:ingest
npm run build
npx playwright install chromium
npm run test:browser
npm run test:live-ui
npm run test:upload-ui
```

- [ ] Invalid rights and hostile metadata are rejected before creating uploads.
- [ ] Host/Origin restrictions and maximum size hold.
- [ ] POST and PATCH return correct tus URLs and offsets; stale PATCH is refused.
- [ ] HEAD after restarting the server resumes from persisted byte offset.
- [ ] Complete upload creates correct server SHA-256, quarantine-only receipt.
- [ ] Browser upload from Creator Studio can finish and show the receipt.
- [ ] Existing VOD, creator draft and mock MoQ UI test suites remain green.
- [ ] Real Ubuntu/Chrome long-file pause/resume works.
- [ ] No video file is accessible over public web paths.

## Next architecture milestone: Holochain-signed catalogue (NOT implemented)

A later milestone should authenticate a publisher as an actual Holochain agent and have that agent sign an immutable reference to a reviewed asset manifest and its SHA-256. The rights-review state and permitted viewing models must be explicit. Video bytes remain in controlled storage off the public DHT. Only approved media can move from quarantined to published, with audited transition checks. Signed creator identity is not equivalent to independently verified distribution rights.
