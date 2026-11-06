import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaybackMetrics } from '../src/core/qoe.js';

test('tracks startup, waiting, seek latency and errors', () => {
  let now = 0;
  const metrics = new PlaybackMetrics(() => now);
  metrics.loadStart();
  now = 1000; metrics.playing();
  now = 1300; metrics.waiting();
  now = 1800; metrics.playing();
  now = 2000; metrics.seeking();
  now = 2150; metrics.seeked();
  metrics.error('test failure');
  const s = metrics.snapshot(null);
  assert.equal(s.startupMs, 1000);
  assert.equal(s.stalls, 1);
  assert.equal(s.stallMs, 500);
  assert.equal(s.seeks, 1);
  assert.equal(s.seekP95Ms, 150);
  assert.equal(s.errorCount, 1);
});
test('ignores duplicate waiting and resets between sources', () => {
  let now = 10;
  const m = new PlaybackMetrics(() => now);
  m.loadStart();
  m.waiting(); m.waiting();
  now = 30;
  assert.equal(m.snapshot(null).stalls, 1);
  assert.equal(m.snapshot(null).stallMs, 20);
  m.loadStart();
  assert.equal(m.snapshot(null).stalls, 0);
  assert.equal(m.snapshot(null).startupMs, null);
});
test('computes buffered ahead and dropped frames from media', () => {
  const m = new PlaybackMetrics(() => 0);
  const media = {
    currentTime: 8, duration: 16,
    buffered: { length: 2, start: i => i === 0 ? 0 : 7, end: i => i === 0 ? 5 : 12 },
    getVideoPlaybackQuality: () => ({ droppedVideoFrames: 2 })
  };
  assert.equal(m.snapshot(media).bufferedAhead, 4);
  assert.equal(m.snapshot(media).droppedFrames, 2);
});
