> Historical sprint record. Current integrated status, safe test setup and remaining gates: [RC Sprint 1 report](docs/release/rc-sprint1-report.md).

# Sprint 08 — Core viewer foundation (home, explore, detail, watch)

## Purpose

Transform the existing *playback laboratory* into the beginnings of a coherent viewer journey, **without** claiming that the Holochain Video public catalogue, rights clearance, payment or media hosting is ready.

This work is intentionally independent of the separate design-principles conversation. At implementation time, the connected Notion Video hub contained no confirmed Video-specific design-system decisions to apply. Colours/gradients and artwork in `src/viewer.css` are **provisional**, not adopted brand decisions.

## User flows delivered

1. **Discover / Home:** responsive hero for a synthetic HLS fixture, three test-video cards and an explicit warning about preview mode.
2. **Explore:** client-side search across fixture titles/descriptions/tags, accessible category filters, counts, no-results and reset.
3. **Video details:** one stable route per fixture, precise duration/format/availability messaging, explicit *not offered* rentals/purchases, CTA to watch.
4. **Watch:** reuse the actual existing Video.js/HLS.js player and its retry, resume, seek and QoE instrumentation; return to detail.
5. **Browser navigation:** strict hash routes `#/home`, `#/explore`, `#/video/:knownId`, `#/watch/:knownId` support back/forward. Invalid/unknown IDs cannot resolve a source.
6. **Accessibility:** keyboard-operable navigation/cards/filters; visible focus; labelled search, counts and buttons; responsive layout and reduced-motion-aware cards.
7. **Isolation:** previous Playback lab, MoQ live, Creator Studio and Catalogue proposals screens remain accessible from dedicated development navigation.

## Fixture/trust boundary

- All three cards reuse only generated local fixtures, created by `npm run demo:vod`. They are clearly labelled **SYNTHETIC DEMO** with CSS-only decorative artwork; do not imply three separately licensed real films exist.
- This is **NOT a public catalogue** and the source list is **not derived from** Holochain's `VideoProposal`, `RightsReview`, Creator Studio drafts, quarantined media, imported JSON or arbitrary network URLs.
- `playableViewerSource` resolves only the exact canonical in-memory synthetic fixture objects, never arbitrary callers' objects or fake published flags.
- No external media, signed media URLs, subscriptions, user identities, payments or playback permissions are added in this sprint.
- Existing opaque local resume IDs work for demo files. Watch history, tokens and personal preferences are not written to the public Holochain DHT.

## Implemented files

- `src/ViewerExperience.tsx`: Home/Explore/Detail/Watch UI; uses existing `Player`.
- `src/viewer.css`: provisional, responsive viewer-specific presentation, not a final design-system declaration.
- `src/core/viewer-catalogue.js`: strict labelled synthetic fixtures and playback allowlist.
- `src/core/viewer-navigation.js`: strict safe hash navigation.
- `src/App.tsx`: Viewer is default; Playback lab and earlier work are still reachable under development navigation.
- `tests/viewer-catalogue.test.mjs` and `tests/e2e/viewer.spec.mjs`: source authorisation, search, history, watch, mobile and regression coverage.
- The original Player e2e tests now explicitly open Playback lab before checking existing controls; assertions remain otherwise unchanged.

## Run locally

```bash
git fetch origin sprint-8/viewer-foundation:refs/remotes/origin/sprint-8/viewer-foundation
git switch --track -c sprint-8/viewer-foundation origin/sprint-8/viewer-foundation
npm install
npm run demo:vod
npm run test
npm run build
npx playwright install chromium
npm run test:browser
npm run dev
```

Open http://127.0.0.1:5173 → **Discover**. From Home, open a card → details → Watch demo. Browse via Explore and search/filter test media. Playback laboratory remains available separately.

## Acceptance criteria

- [ ] CI Node + TypeScript/Vite build passes, including older player/creator/Holochain tests.
- [ ] Chromium Home → details → watch HLS manifest loads and video reaches readyState > 0.
- [ ] Search, filter, no-results, reset, strict invalid deep-link and history tests pass.
- [ ] Mobile 390px layout does not overflow horizontally; keyboard controls remain accessible.
- [ ] Existing Playback lab, Creator Studio, MoQ and RightsReview regressions pass.
- [ ] User reviews home/detail/watch flows against the **Video-specific** design principles from their other conversation.
- [ ] No DHT proposal, creator quarantine receipt or unreviewed asset is promoted to a publicly playable fixture.
- [ ] Real Chrome/Edge/Electron manual UX review (Linux Electron issue still open).

## Next design/UI phases

After the agreed design principles are available: apply final typography, colours, icons and interaction tokens; add real thumbnail rendering and independent title posters; support approved signed catalogue discovery only **after** trusted publication and media-origin gates; add a real viewer Library/watchlist, series, chapters/seek thumbnails, accessible subtitle/audio selectors, and channel pages. Paid offers, rentals, permanent offline exports and live A/V remain separate gated engineering milestones.
