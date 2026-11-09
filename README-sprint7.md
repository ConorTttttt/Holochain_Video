> Historical sprint record. Current integrated status, safe test setup and remaining gates: [RC Sprint 1 report](docs/release/rc-sprint1-report.md).

# Sprint 7 — independent rights review (not public distribution)

**Sprint 7 is an experimental Holochain reviewer governance layer** stacked on Sprint 6. It is not yet a public publishing backend.

The Holochain 0.7 video catalogue integrity zome now accepts separately agent-signed rights findings only from agent public keys configured in the DNA's immutable `reviewer_agents` property. **The default list is empty (no reviewers).** The browser's Catalogue proposals page gains a proposal review inspector and a guarded reviewer action.

## Browser-only developer check

```bash
git fetch origin sprint-7/reviewer-governance:refs/remotes/origin/sprint-7/reviewer-governance
git switch --track -c sprint-7/reviewer-governance origin/sprint-7/reviewer-governance
npm install
npm run demo:vod
npm run test
npm run test:review
npm run build
npm run dev
```

Open http://127.0.0.1:5173 → **Catalogue proposals**. Without an authenticated local Holochain conductor the review/write controls remain disabled.

For a **real two-agent test**, first create a reviewer **public** key in its conductor with `npm run catalogue:reviewer-key -- --admin 65000`; add it to the DNA's `reviewer_agents` YAML before packaging. Then build WASM, pack, install the **same DNA** for reviewer and publisher, and import their separate authorised app credentials. See [SPRINT-07.md](SPRINT-07.md) for full setup, required security checks and known migration caveats.

The existence of a reviewer record grants **neither public playback nor permanent file export**. No footage, contracts, signed URLs, keys or purchases go into the public review DHT entries.
