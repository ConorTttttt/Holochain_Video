// Shared browser/Node validation for LOCAL, UNPUBLISHED creator drafts.
// Assertions are not verification of copyright or payment rights.
// No URLs, filenames, file paths, auth tokens or contracts belong in drafts.
export const CREATOR_DRAFT_SCHEMA = 'holochain-video.creator-draft.v1';
export const OFFER_INTENTS = ['free', 'permanent-export', 'rental', 'subscription'];
export const RIGHTS_BASES = ['original', 'licensed'];

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function field(value, name, max, required = true) {
  if (typeof value !== 'string') throw new Error(name + ' must be text.');
  const clean = value.trim();
  if (clean.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(clean)) {
    throw new Error(name + ' contains invalid characters or is too long.');
  }
  if (required && clean.length === 0) throw new Error(name + ' is required.');
  return clean;
}

export function validateCreatorDraft(candidate) {
  if (!plainObject(candidate)) throw new Error('Creator draft must be an object.');
  if (candidate.schema !== CREATOR_DRAFT_SCHEMA) throw new Error('Unknown creator draft schema.');
  const title = field(candidate.title, 'Title', 160);
  const creator = field(candidate.creator, 'Creator name', 100);
  const description = field(candidate.description ?? '', 'Description', 2000, false);
  const basis = candidate.rights?.basis;
  if (!RIGHTS_BASES.includes(basis)) throw new Error('Choose original or licensed rights.');
  const licenseRef = field(candidate.rights?.licenseRef ?? '', 'Licence reference', 240, basis === 'licensed');
  if (basis === 'licensed' && licenseRef.length < 3) {
    throw new Error('Licensed content requires a non-sensitive licence reference.');
  }
  if (candidate.rights?.confirmOwnershipOrLicense !== true ||
      candidate.rights?.mayStream !== true || candidate.rights?.mayTranscode !== true) {
    throw new Error('Confirm your distribution rights, streaming and transcoding permission.');
  }
  const offerIntent = candidate.offerIntent;
  if (!OFFER_INTENTS.includes(offerIntent)) throw new Error('Unknown intended offering.');
  const mayExport = candidate.rights?.mayExport === true;
  if (offerIntent === 'permanent-export' && !mayExport) {
    throw new Error('Permanent purchases require explicit exportable-file permission.');
  }
  const draft = {
    schema: CREATOR_DRAFT_SCHEMA,
    status: 'draft',
    title,
    creator,
    description,
    offerIntent,
    rights: {
      basis,
      licenseRef: basis === 'licensed' ? licenseRef : '',
      confirmOwnershipOrLicense: true,
      mayStream: true,
      mayTranscode: true,
      mayExport
    }
  };
  return draft;
}

export function createCreatorDraft(fields) {
  return validateCreatorDraft({ schema: CREATOR_DRAFT_SCHEMA, ...fields });
}
