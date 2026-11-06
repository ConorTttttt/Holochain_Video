import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogueProposalInput, verifyQuarantineReceipt } from '../src/core/catalogue-proposal.js';

const receipt = () => ({
  schema:'holochain-video.ingest-receipt.v1', id:'f'.repeat(32),
  state:'quarantined', bytes:100000, sha256:'a'.repeat(64),
  title:'Test video',creator:'Test channel',rightsBasis:'original',
  exportPermissionClaimed:false,offerIntent:'free',
  published:false,rightsVerified:false,transcodeStarted:false
});
test('creates a minimal signed-zome request without file paths, upload IDs or publisher impersonation', () => {
  const r=receipt();
  const proposed=buildCatalogueProposalInput({...r, localPath:'/home/me/private.mp4', token:'secret'},'Public synopsis');
  assert.deepEqual(Object.keys(proposed).sort(),[
    'creator_display_name','description','export_permission_claimed','offer_intent',
    'rights_basis','source_bytes','source_sha256','title'
  ]);
  assert.equal(proposed.source_sha256,'a'.repeat(64));
  assert.equal(proposed.description,'Public synopsis');
  assert.equal(JSON.stringify(proposed).includes('private.mp4'),false);
  assert.equal(JSON.stringify(proposed).includes('publisher'),false);
});
test('rejects unquarantined, already published or unreviewed-intent corruption', () => {
  assert.throws(()=>verifyQuarantineReceipt({...receipt(),state:'published'}),/quarantine/);
  assert.throws(()=>verifyQuarantineReceipt({...receipt(),rightsVerified:true}),/quarantine/);
  assert.throws(()=>verifyQuarantineReceipt({...receipt(),published:true}),/quarantine/);
  assert.throws(()=>verifyQuarantineReceipt({...receipt(),sha256:'bad'}),/SHA-256/);
});
test('does not allow invalid paid export rights or missing rights basis', () => {
  assert.throws(()=>buildCatalogueProposalInput({...receipt(),offerIntent:'permanent-export'}),/Offline-export/);
  assert.throws(()=>buildCatalogueProposalInput({...receipt(),rightsBasis:undefined}),/rights/);
  assert.equal(buildCatalogueProposalInput({...receipt(),offerIntent:'permanent-export',exportPermissionClaimed:true}).offer_intent,'permanent-export');
});
test('rejects overly detailed/private synopsis fields', () => {
  assert.throws(()=>buildCatalogueProposalInput(receipt(),'x'.repeat(501)),/500/);
  assert.throws(()=>buildCatalogueProposalInput(receipt(),'private\u0000notes'),/control/);
});
