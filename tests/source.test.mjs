import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRemoteSource, createLocalSource, demoSource } from '../src/core/source.js';

test('classifies HLS case-insensitively, even with a query string', () => {
  assert.equal(parseRemoteSource('https://example.com/video.M3U8?token=abc').kind, 'hls');
  assert.equal(parseRemoteSource('https://example.com/video.mp4').kind, 'file');
});
test('permits explicitly selected HLS for extensionless URLs', () => {
  assert.equal(parseRemoteSource('https://example.com/playback', 'hls').kind, 'hls');
});
test('blocks untrusted schemes, credentials and public plaintext HTTP', () => {
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'http://example.com/a.mp4', 'https://user:pass@example.com/a.m3u8']) {
    assert.throws(() => parseRemoteSource(url));
  }
});
test('accepts local development HTTP and rejects malformed input', () => {
  assert.equal(parseRemoteSource('http://127.0.0.1:8000/master.m3u8').kind, 'hls');
  assert.throws(() => parseRemoteSource('/relative/path'));
});
test('local sources must be browser blob URLs', () => {
  assert.equal(createLocalSource('blob:https://example.com/123', 'my.mp4').origin, 'local');
  assert.throws(() => createLocalSource('file:///C:/private.mp4', 'bad.mp4'));
});
test('demo source variants are explicit', () => {
  assert.equal(demoSource('hls').kind, 'hls');
  assert.equal(demoSource('mp4').kind, 'file');
  assert.throws(() => demoSource('bad'));
});
