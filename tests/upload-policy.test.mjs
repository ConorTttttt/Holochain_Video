import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUploadMetadata, acceptLocalRequest, validateUploadId,
  MAX_UPLOAD_BYTES, STUDIO_ORIGIN, INGEST_HOST } from '../src/core/upload-policy.js';
import { readFileSync } from 'node:fs';

const draft = readFileSync('tests/fixtures/creator-draft.json', 'utf8');
const metadata = {
  filename: 'demo.mp4',
  filetype: 'video/mp4',
  draft
};
test('upload creation validates prior rights declarations and an explicit file length', () => {
  const v = parseUploadMetadata(metadata, 1024);
  assert.equal(v.draft.status, 'draft');
  assert.equal(v.draft.title, 'Synthetic video test');
  assert.throws(() => parseUploadMetadata(metadata, 0), /length/);
  assert.throws(() => parseUploadMetadata(metadata, MAX_UPLOAD_BYTES + 1), /limit/);
  assert.throws(() => parseUploadMetadata(metadata, null), /length/);
});
test('upload metadata refuses extra user-provided paths and oversized drafts', () => {
  assert.throws(() => parseUploadMetadata({...metadata, storagePath:'../../public'},123), /only/);
  assert.throws(() => parseUploadMetadata({...metadata, filename:'../../demo.mp4'},123), /filename/);
  assert.throws(() => parseUploadMetadata({...metadata, draft:'x'.repeat(8193)},123), /size limit/);
  assert.throws(() => parseUploadMetadata({...metadata, draft:'bad json'},123), /JSON/);
});
test('private local service rejects cross-site mutations and DNS rebind authorities', () => {
  assert.equal(acceptLocalRequest('POST', INGEST_HOST, STUDIO_ORIGIN),true);
  assert.equal(acceptLocalRequest('PATCH', INGEST_HOST, STUDIO_ORIGIN),true);
  assert.equal(acceptLocalRequest('POST', INGEST_HOST, 'https://attacker.example'),false);
  assert.equal(acceptLocalRequest('PATCH', INGEST_HOST, undefined),false);
  assert.equal(acceptLocalRequest('GET','attacker.example:4785',undefined),false);
  assert.equal(acceptLocalRequest('HEAD',INGEST_HOST,undefined),true);
  assert.equal(validateUploadId('a'.repeat(32)),true);
  assert.equal(validateUploadId('../bad'),false);
});
