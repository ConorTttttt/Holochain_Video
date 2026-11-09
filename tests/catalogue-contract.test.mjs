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
  assert.ok(html.includes("script-src 'self' 'wasm-unsafe-eval';"));
  assert.equal(html.includes(" 'unsafe-eval'"), false);
  assert.ok(html.includes('ws://127.0.0.1:65001'));
  assert.ok(html.includes("object-src 'none'"));
  assert.ok(html.includes("frame-src 'none'"));
});

test('rights review requires immutable DNA author governance and never grants public playback',()=>{
  const integrity=readFileSync('dna/video_catalogue/integrity/src/lib.rs','utf8');
  const coordinator=readFileSync('dna/video_catalogue/coordinator/src/lib.rs','utf8');
  const manifest=readFileSync('dna/video_catalogue/workdir/dna.yaml','utf8');
  assert.match(manifest,/reviewer_agents: \[\]/);
  assert.match(integrity,/\#\[dna_properties\]/);
  assert.match(integrity,/reviewer_allowed\(author\)/);
  assert.match(integrity,/proposal\.publisher==author\.to_string\(\)/);
  assert.match(integrity,/d\.grants_playback \|\| d\.grants_export/);
  assert.match(coordinator,/fn submit_rights_review/);
  assert.match(coordinator,/reviewer_allowed\(&me\)/);
  assert.doesNotMatch(coordinator,/pub fn publish_video/);
});
