import test from 'node:test';
import assert from 'node:assert/strict';
import { createCreatorDraft, validateCreatorDraft, CREATOR_DRAFT_SCHEMA } from '../src/core/creator-draft.js';

const valid = {
  title: 'Sample short film', creator: 'Local creator', description: 'A synthetic fixture',
  offerIntent: 'free',
  rights: { basis: 'original', mayStream: true, mayTranscode: true,
    mayExport: false, confirmOwnershipOrLicense: true }
};
test('validates and normalises a local draft, never grants published status', () => {
  const d = createCreatorDraft({...valid, title:'  Sample short film  ', status:'published', token:'private'});
  assert.equal(d.title, 'Sample short film');
  assert.equal(d.status, 'draft');
  assert.equal(d.schema, CREATOR_DRAFT_SCHEMA);
  assert.equal('token' in d, false);
});
test('licensed works require an explicit reference and distribution permissions', () => {
  assert.throws(() => createCreatorDraft({...valid, rights:{...valid.rights, basis:'licensed'}}), /reference/);
  assert.equal(createCreatorDraft({...valid, rights:{...valid.rights, basis:'licensed', licenseRef:'Contract-2026-01'}}).rights.basis, 'licensed');
  assert.throws(() => createCreatorDraft({...valid, rights:{...valid.rights, mayTranscode:false}}), /permission/);
});
test('permanent-export intent cannot be selected without explicit file-export permission', () => {
  assert.throws(() => createCreatorDraft({...valid, offerIntent:'permanent-export'}), /exportable-file/);
  const good = createCreatorDraft({...valid, offerIntent:'permanent-export', rights:{...valid.rights, mayExport:true}});
  assert.equal(good.offerIntent,'permanent-export');
  assert.equal(good.rights.mayExport,true);
});
test('rejects unknown schemas, empty title, invalid offering and excessive fields', () => {
  assert.throws(() => validateCreatorDraft({...valid, schema:'legacy'}), /schema/);
  assert.throws(() => createCreatorDraft({...valid, title:'   '}), /Title/);
  assert.throws(() => createCreatorDraft({...valid, offerIntent:'paid-anything'}), /offering/);
  assert.throws(() => createCreatorDraft({...valid, description:'x'.repeat(2001)}), /too long/);
  assert.throws(() => createCreatorDraft({...valid, creator:'bad\u0000value'}), /invalid/);
});
