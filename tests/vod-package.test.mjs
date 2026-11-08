import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';

const out = resolve('public/vod-test');
test('packaged VOD has aligned 360p and 180p fMP4 HLS renditions', () => {
  const metadata = JSON.parse(readFileSync(join(out, 'package-metadata.json')));
  assert.equal(metadata.inputHeight, 360);
  assert.equal(metadata.ladder.length, 2);
  assert.equal(metadata.hasAudio, true);
  const master = readFileSync(join(out, 'master.m3u8'), 'utf8');
  assert.equal((master.match(/#EXT-X-STREAM-INF/g) || []).length, 2);
  for (let i = 0; i < 2; i++) {
    const body = readFileSync(join(out, 'rendition_' + i + '.m3u8'), 'utf8');
    assert.match(body, /#EXT-X-INDEPENDENT-SEGMENTS/);
    assert.match(body, /#EXT-X-MAP/);
    assert.match(body, /#EXT-X-ENDLIST/);
    assert.ok(statSync(join(out, 'init_' + i + '.mp4')).size > 100);
  }
});
