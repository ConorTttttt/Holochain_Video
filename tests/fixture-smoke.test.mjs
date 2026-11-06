import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const demo = join(root, 'public', 'demo');

test('synthetic source and both HLS variants exist', () => {
  assert.ok(statSync(join(demo, 'demo.mp4')).size > 1000);
  const master = readFileSync(join(demo, 'master.m3u8'), 'utf8');
  assert.match(master, /#EXTM3U/);
  assert.match(master, /#EXT-X-STREAM-INF/);
  for (const level of [0, 1]) {
    const playlist = readFileSync(join(demo, 'v' + level + '.m3u8'), 'utf8');
    assert.match(playlist, /#EXT-X-MAP/);
    assert.match(playlist, /#EXT-X-ENDLIST/);
    assert.ok(statSync(join(demo, 'init_' + level + '.mp4')).size > 100);
  }
  assert.match(readFileSync(join(demo, 'captions.vtt'), 'utf8'), /^WEBVTT/);
});
