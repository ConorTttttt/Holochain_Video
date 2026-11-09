// Sprint 8 viewer fixtures. These are *synthetic, generated test media only*.
// No Holochain proposal, quarantine receipt or reviewer finding is a playable
// asset. Production catalogue data must pass a separate authorised release gate.
import { demoSource } from './source.js';

export const VIEWER_CATALOGUE_SCHEMA = 'holochain-video.viewer-fixtures.v1';
const fixtures = Object.freeze([
  Object.freeze({
    id: 'adaptive-test',
    title: 'Adaptive Streaming Test',
    creator: 'Holochain Video Test Lab',
    description: 'Explore how a locally generated HLS package behaves when you play, seek and resume. This is synthetic sample media, not a released creator video.',
    category: 'Streaming',
    tags: Object.freeze(['HLS', 'Adaptive quality', 'Test media']),
    durationSeconds: 12,
    artwork: 'aqua',
    fixture: 'vod',
    status: 'synthetic_demo',
    published: false
  }),
  Object.freeze({
    id: 'motion-test',
    title: 'Motion & Colour Test',
    creator: 'Holochain Video Test Lab',
    description: 'A short, synthetic MP4 used to test browser decoding, seeking and playback controls. No third-party film or licensed work is included.',
    category: 'MP4',
    tags: Object.freeze(['MP4', 'Local sample', 'Motion']),
    durationSeconds: 12,
    artwork: 'violet',
    fixture: 'mp4',
    status: 'synthetic_demo',
    published: false
  }),
  Object.freeze({
    id: 'caption-test',
    title: 'Captions & HLS Test',
    creator: 'Holochain Video Test Lab',
    description: 'A generated HLS sample with a WebVTT track for checking caption selection and playback on the web.',
    category: 'Captions',
    tags: Object.freeze(['HLS', 'Captions', 'Accessibility']),
    durationSeconds: 12,
    artwork: 'amber',
    fixture: 'hls',
    status: 'synthetic_demo',
    published: false
  })
]);

export function listViewerFixtures() { return fixtures; }

export function findViewerFixture(id) {
  return typeof id === 'string' ? fixtures.find(item => item.id === id) ?? null : null;
}

export function browseViewerFixtures({ query = '', filter = 'All' } = {}) {
  const accepted = ['All', 'Streaming', 'MP4', 'Captions'];
  if (!accepted.includes(filter)) throw new Error('Unsupported viewer category.');
  const term = String(query ?? '').trim().toLocaleLowerCase().slice(0, 120);
  return fixtures.filter(item =>
    (filter === 'All' || item.category === filter) &&
    (!term || [item.title, item.creator, item.description, item.category, ...item.tags]
      .some(field => field.toLocaleLowerCase().includes(term)))
  );
}

// A review decision is *never* a sufficient condition to make media playable.
// Only the audited synthetic fixture map may resolve an HLS/MP4 source here.
export function playableViewerSource(item) {
  if (!item || item.status !== 'synthetic_demo' || item.published !== false) return null;
  const canonical = findViewerFixture(item.id);
  if (canonical !== item) return null; // no forged object / uploaded proposal
  if (!['vod', 'mp4', 'hls'].includes(item.fixture)) return null;
  return demoSource(item.fixture);
}

export function formatViewerDuration(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '—';
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return mins ? mins + ':' + String(secs).padStart(2,'0') : secs + ' sec';
}
