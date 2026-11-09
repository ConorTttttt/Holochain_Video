# Development

Validated tools: Node 22.23.4, npm 10.9.9, Rust 1.99.0, FFmpeg/FFprobe 8.0.1 and Playwright Chromium. Use the committed npm and Cargo lockfiles. CI pins Node/Rust and installs FFmpeg on Ubuntu.

```bash
npm ci
npm run demo:vod
npm run dev
# Optional separate modes:
npm run dev:desktop
npm run dev:moq
npm run dev:ingest
```

Ordinary development enables neither proxy. MoQ requires the compatible external Rust app-web service on 4480. HOLO_MOQ_DEV_PORT may select another loopback frontend port for MoQ; catalogue and ingest retain the fixed 5173 origin policy. Do not expose these unauthenticated services on LAN/Internet. Stop only your intended development processes when changing modes; tests refuse existing servers.

Holochain browser setup requires a separately installed Holochain 0.7 conductor, the same packed catalogue hApp and a pinned-origin App interface. No conductor is started or modified by the ordinary build. Build and pack only a new intended test network:

```bash
cargo test --locked --manifest-path dna/video_catalogue/Cargo.toml
RUSTFLAGS='--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined' cargo build --locked --manifest-path dna/video_catalogue/Cargo.toml --release --target wasm32-unknown-unknown
hc dna pack dna/video_catalogue/workdir
hc app pack dna/video_catalogue/workdir
```

Install wasm32-unknown-unknown with rustup if needed. The non-JS unsupported randomness backend fails if requested at runtime; allow-undefined preserves Holochain's conductor host imports with the modern linker. Do not replace these with browser randomness or remove compatibility flags without investigating the dependency/ABI.

Use SPRINT-06.md for app setup and token renewal, SPRINT-07.md for reviewer public-key generation and immutable governance configuration. Add `--reviewer` to catalogue:setup and catalogue:grant-rotate only for intended reviewer signing grants. Default grants explicitly list six proposal/inspection functions; reviewer mode adds only submit_rights_review. This signing scope does not confer DNA authority. Existing three-function grants require an explicit on-host provisioning decision before new review calls work. Never run setup against an existing cell as an upgrade procedure.

Auth JSON contains private signing keys, tokens and capability secrets: keep outside served assets, mode 0600, never upload or commit it. Imported tokens are not mirrored into DOM attributes. New `.local-catalogue-*.json` ignore coverage includes reviewer files. No credential files were read for consolidation.

Host mutation is deliberately manual. Follow SPRINT-06-SECURITY-CLOSURE.md exactly for audits, offline config backup/hardening, same-agent exact-grant rotation and hash-verified recoverable synthetic-upload cleanup. Run read-only audits first; apply only after explicit host authorization. Do not substitute user media IDs or reuse the production sandbox. Review #21 before executing any --apply command.

Real-agent security acceptance is explicitly opt-in: `npm run catalogue:acceptance:isolated`. See [acceptance and migration proposal](release/rc-sprint1-holochain-acceptance.md) for isolation, tool requirements and actual acceptance results. It never uses the existing Sprint 6 sandbox.
