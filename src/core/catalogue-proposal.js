// Contract shared with the Sprint 6 video_catalogue Rust zome.
// A local quarantine receipt is NOT a verified rights or publisher identity.
export const CATALOGUE_PROPOSAL_SCHEMA = 'holochain-video.catalogue-proposal.v1';

export function verifyQuarantineReceipt(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      data.schema !== 'holochain-video.ingest-receipt.v1' ||
      data.state !== 'quarantined' ||
      data.published !== false || data.rightsVerified !== false ||
      data.transcodeStarted !== false) {
    throw new Error('Select a completed, unreviewed Sprint 5 quarantine receipt.');
  }
  if (typeof data.id !== 'string' || !/^[0-9a-f]{32}$/.test(data.id) ||
      typeof data.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(data.sha256) ||
      !Number.isSafeInteger(data.bytes) || data.bytes < 1 ||
      data.bytes > 2 * 1024 * 1024 * 1024) {
    throw new Error('Receipt ID, source size or SHA-256 is invalid.');
  }
  const validText = (value, max) => typeof value === 'string' &&
    value.trim().length > 0 && value.trim().length <= max && !/[\u0000-\u001f]/.test(value);
  if (!validText(data.title, 160) || !validText(data.creator, 100)) {
    throw new Error('Receipt title or creator display name is invalid.');
  }
  if (!['free','rental','subscription','permanent-export'].includes(data.offerIntent) ||
      !['original','licensed'].includes(data.rightsBasis) ||
      typeof data.exportPermissionClaimed !== 'boolean') {
    throw new Error('Receipt is missing a valid rights/offer declaration. Use a Sprint 6 receipt.');
  }
  if (data.offerIntent === 'permanent-export' && !data.exportPermissionClaimed) {
    throw new Error('Offline-export permission was not declared.');
  }
  return {
    title: data.title.trim(),
    creator: data.creator.trim(),
    sha256: data.sha256,
    bytes: data.bytes,
    rightsBasis: data.rightsBasis,
    offerIntent: data.offerIntent,
    exportPermissionClaimed: data.exportPermissionClaimed
  };
}

export function buildCatalogueProposalInput(receipt, synopsis = '') {
  const r = verifyQuarantineReceipt(receipt);
  const description = String(synopsis).trim();
  if (description.length > 500 || /[\u0000-\u001f]/.test(description)) {
    throw new Error('Public synopsis must be 500 characters or less, without control characters.');
  }
  // A real Holochain zome obtains publisher from the signed caller, not input.
  // No raw video, receipt ID, local path, token, private licence or claim of approval.
  return {
    title: r.title,
    creator_display_name: r.creator,
    description,
    source_sha256: r.sha256,
    source_bytes: r.bytes,
    rights_basis: r.rightsBasis,
    export_permission_claimed: r.exportPermissionClaimed,
    offer_intent: r.offerIntent
  };
}
