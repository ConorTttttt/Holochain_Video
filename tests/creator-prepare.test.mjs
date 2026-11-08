import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, existsSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

function run(input, draft, output, rest = []) {
  return spawnSync(process.execPath, [
    'scripts/prepare-creator.mjs',
    '--input', input, '--draft', draft, '--output', output, ...rest
  ], { encoding:'utf8', cwd: resolve('.'), timeout: 180000 });
}
const input = resolve('public/demo/demo.mp4');
const goodDraft = resolve('tests/fixtures/creator-draft.json');
const tmp = mkdtempSync(join(tmpdir(), 'holo-creator-ci-'));
test('prepares an unpublished HLS package with a poster, source checksum and local catalogue', { timeout: 180000 }, () => {
  const output = join(tmp, 'sample');
  const captions = resolve('public/demo/captions.vtt');
  const result = run(input, goodDraft, output, ['--captions', captions]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const catalog = JSON.parse(readFileSync(join(output, 'catalogue-draft.json'), 'utf8'));
  assert.equal(catalog.status, 'draft');
  assert.equal(catalog.verifiedRights, false);
  assert.equal(catalog.title, 'Synthetic video test');
  assert.equal(catalog.media.hls, 'hls/master.m3u8');
  assert.equal(catalog.media.captions, 'captions.vtt');
  assert.equal(catalog.media.exportablePurchaseFile, null);
  assert.equal(catalog.source.height, 360);
  const sha = createHash('sha256').update(readFileSync(input)).digest('hex');
  assert.equal(catalog.source.sha256, sha);
  const dump = JSON.stringify(catalog);
  assert.ok(!dump.includes(input), 'no source file path embedded in catalogue');
  assert.ok(statSync(join(output, 'poster.jpg')).size > 1000);
  assert.match(readFileSync(join(output, 'hls/master.m3u8'),'utf8'), /#EXT-X-STREAM-INF/);
  assert.match(readFileSync(join(output, 'captions.vtt'),'utf8'), /^WEBVTT/);
});
test('refuses to overwrite a creator package', () => {
  const result = run(input, goodDraft, join(tmp, 'sample'));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /already exists/);
});
test('refuses output inside publicly served assets', () => {
  const result = run(input, goodDraft, resolve('public/creator-film'));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /public/);
  assert.equal(existsSync(resolve('public/creator-film')), false);
});
test('refuses output through symlink into the publicly served directory', () => {
  const alias = join(tmp, 'public-alias');
  symlinkSync(resolve('public'), alias, 'dir');
  const target = join(alias, 'symlinked-creator-film');
  const result = run(input, goodDraft, target);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /public/);
  assert.equal(existsSync(resolve('public/symlinked-creator-film')), false);
});
test('refuses malformed/licence-unconfirmed rights before creating an output', () => {
  const badFile = join(tmp, 'invalid-draft.json');
  const invalid = JSON.parse(readFileSync(goodDraft, 'utf8'));
  invalid.rights.basis = 'licensed';
  invalid.rights.licenseRef = '';
  writeFileSync(badFile, JSON.stringify(invalid));
  const result = run(input, badFile, join(tmp, 'invalid'));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /reference/);
  assert.equal(existsSync(join(tmp, 'invalid')), false);
});
test.after(() => { rmSync(tmp, { force: true, recursive: true }); });
