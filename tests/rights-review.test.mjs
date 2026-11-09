import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRightsReviewInput, canReviewProposal } from '../src/core/rights-review.js';
const hash = new Uint8Array(39);
test('rights review request contains only action hash, finding and reason',()=>{
  const d=makeRightsReviewInput(hash,'needs_information','needs_documents');
  assert.deepEqual(Object.keys(d).sort(),['finding','proposal_hash','reason_code']);
  assert.deepEqual(d.proposal_hash,hash);
  assert.throws(()=>makeRightsReviewInput('not-an-action','rejected','missing_rights'),/action hash/);
  assert.throws(()=>makeRightsReviewInput(hash,'approve_public_video','original_evidence'),/Invalid review/);
  assert.throws(()=>makeRightsReviewInput(hash,'evidence_checked','contract-private-text'),/reason/);
});
test('untrusted client UI never allows self-review, missing reviewer permission or approved content',()=>{
  const p={publisher:'Alice',status:'awaiting_review',rights_verified:false,publicly_playable:false};
  assert.equal(canReviewProposal('Bob',p,true),true);
  assert.equal(canReviewProposal('Alice',p,true),false);
  assert.equal(canReviewProposal('Bob',p,false),false);
  assert.equal(canReviewProposal('Bob',{...p,publicly_playable:true},true),false);
});

test('missing identities never enable review controls',()=>{
  const p={publisher:'Alice',status:'awaiting_review',rights_verified:false,publicly_playable:false};
  assert.equal(canReviewProposal('',p,true),false);
  assert.equal(canReviewProposal('Bob',{...p,publisher:undefined},true),false);
});
