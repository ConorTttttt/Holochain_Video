// UI-side convenience validation; the real authority lives in the Holochain
// integrity zome and immutable DNA reviewer allowlist, never in this client.
export const FINDINGS = ['evidence_checked','rejected','needs_information'];
export const REASONS = ['original_evidence','licensed_evidence','missing_rights','needs_documents','other'];
export function makeRightsReviewInput(proposalHash, finding, reasonCode) {
  if (!(proposalHash instanceof Uint8Array) || proposalHash.length!==39) {
    throw new Error('Choose a valid Holochain action hash.');
  }
  if (!FINDINGS.includes(finding)) throw new Error('Invalid review finding.');
  if (!REASONS.includes(reasonCode)) throw new Error('Invalid review reason code.');
  return { proposal_hash:proposalHash, finding, reason_code:reasonCode };
}
export function canReviewProposal(authorKey, proposal, authorised) {
  return authorised===true && typeof authorKey==='string' && authorKey.length>0 &&
    typeof proposal?.publisher==='string' && proposal.publisher.length>0 &&
    proposal && proposal.publisher!==authorKey &&
    proposal.status==='awaiting_review' &&
    proposal.rights_verified===false &&
    proposal.publicly_playable===false;
}
