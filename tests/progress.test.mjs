import test from 'node:test';
import assert from 'node:assert/strict';
import { readProgress, saveProgress, clearProgress } from '../src/core/progress.js';

function storage() {
  const entries = new Map();
  return {
    getItem(key) { return entries.get(key) ?? null; },
    setItem(key, value) { entries.set(key, value); },
    removeItem(key) { entries.delete(key); },
    entries
  };
}

test('restores an opaque test title, not its URL', () => {
  const store = storage();
  const now = 1000000;
  assert.equal(saveProgress('demo-hls', 31.8, 80, store, now), true);
  assert.equal(readProgress('demo-hls', 80, store, now + 1000), 31);
  assert.equal(readProgress('demo-mp4', 80, store, now + 1000), null);
  assert.equal([...store.entries.keys()][0], 'holochain-video:resume:v1:demo-hls');
});
test('ignores near-start, near-end, corrupt, wrong-duration and stale positions', () => {
  const store = storage();
  assert.equal(saveProgress('demo-hls', 1, 80, store, 10), false);
  assert.equal(saveProgress('demo-hls', 78, 80, store, 10), false);
  assert.equal(saveProgress('demo-hls', 40, 80, store, 10), true);
  assert.equal(readProgress('demo-hls', 120, store, 11), null);
  assert.equal(saveProgress('demo-hls', 40, 80, store, 10), true);
  assert.equal(readProgress('demo-hls', 80, store, 10 + 91 * 86400000), null);
  store.setItem('holochain-video:resume:v1:demo-hls', 'not JSON');
  assert.equal(readProgress('demo-hls', 80, store, 10), null);
});
test('refuses sensitive identifiers and gracefully handles disabled storage', () => {
  const store = storage();
  assert.equal(saveProgress('https://example.org/private?token=xyz', 20, 60, store), false);
  assert.equal(saveProgress('blob:private', 20, 60, store), false);
  const denied = { getItem() { throw Error('SecurityError'); }, setItem() { throw Error('SecurityError'); } };
  assert.equal(saveProgress('demo-hls', 20, 60, denied), false);
  assert.equal(readProgress('demo-hls', 60, denied), null);
});
test('clears completed title and does not resume it', () => {
  const store = storage();
  saveProgress('demo-hls', 20, 60, store, 100);
  clearProgress('demo-hls', store);
  assert.equal(readProgress('demo-hls', 60, store, 100), null);
});
