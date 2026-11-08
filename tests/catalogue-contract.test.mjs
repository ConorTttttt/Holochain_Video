import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('DNA manifest and role match the Holochain JavaScript client', () => {
  const dna=readFileSync('dna/video_catalogue/workdir/dna.yaml','utf8');
  const happ=readFileSync('dna/video_catalogue/workdir/happ.yaml','utf8');
  assert.match(dna,/name: video_catalogue_integrity/);
  assert.match(dna,/name: video_catalogue\n/);
  assert.match(happ,/name: video_catalogue\n/);
  assert.match(happ,/roles:/);
});
test('catalogue schema is author-derived; no false publish or rights-verification entry exists', () => {
  const integrity=readFileSync('dna/video_catalogue/integrity/src/lib.rs','utf8');
  const coordinator=readFileSync('dna/video_catalogue/coordinator/src/lib.rs','utf8');
  assert.match(integrity,/action\.author\(\)\.to_string\(\)/);
  assert.match(integrity,/p\.rights_verified \|\| p\.publicly_playable/);
  assert.match(coordinator,/publisher: me\.to_string\(\)/);
  assert.match(coordinator,/status: "awaiting_review"/);
  assert.match(coordinator,/rights_verified: false/);
  assert.match(coordinator,/publicly_playable: false/);
  assert.doesNotMatch(coordinator, /fn publish_video/);
});

test('production CSP allows WebAssembly only, preserving strict JS script execution and pinned Holochain API', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.match(html, /script-src 'self' 'wasm-unsafe-eval';/);
  assert.doesNotMatch(html, /(?:^|[\\s;])'unsafe-eval'(?:[\\s;]|$)/);
  assert.match(html, /ws:\\/\\/127\\.0\\.0\\.1:65001/);
  assert.match(html, /object-src 'none'/);
  assert.match(html, /frame-src 'none'/);
});
