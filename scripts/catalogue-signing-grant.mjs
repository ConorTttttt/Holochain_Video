// Revocable zome-call signing credentials for Holochain 0.7.0.
//
// Root cause this module works around (holochain 0.7.0 conductor):
// AdminRequest::RevokeZomeCallCapability writes
//   Delete { deletes_address: <grant action>, deletes_entry_address: H(entry') }
// where entry' is the grant entry re-read from the source chain and re-hashed.
// GrantedFunctions::Listed is a Rust HashSet, so re-serialising a re-read grant
// that lists two or more functions usually produces a different byte order and
// therefore a different entry hash than the one in the grant's Create action.
// ListCapabilityGrants keys revocation on the action hash (reports revoked_at),
// but zome-call authorisation (DhtStore::valid_cap_grants) keys it on the
// grant's ENTRY hash, never finds the Delete, and keeps accepting the signer —
// on every App connection and after conductor restart.
//
// A grant that lists exactly ONE function serialises deterministically, so its
// revocation Delete names the correct entry. Each signing credential is
// therefore issued as one Assigned grant per permitted function; all of them
// share the credential's single cap secret and single signing-key assignee.
// The union of those grants is exactly the requested restricted scope.
import { generateSigningKeyPair, randomCapSecret, setSigningCredentials } from '@holochain/client';
import { timingSafeEqual } from 'node:crypto';

export const SIGNING_GRANT_TAG = 'zome-call-signing-key';

export class GrantAuditError extends Error {
  constructor(code) { super(code); this.name = 'GrantAuditError'; this.code = code; }
}

const b64 = x => Buffer.from(x).toString('base64');
const sameBytes = (a, b) => a instanceof Uint8Array && b instanceof Uint8Array &&
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sameCell = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === 2 &&
  b.length === 2 && a.every((v, i) => sameBytes(v, b[i]));
const functionKey = ([zome, fn]) => zome + '::' + fn;

// The exact, duplicate-free list of [zome, function] pairs of a listed scope.
export function listedScopeFunctions(scope) {
  if (scope?.type !== 'listed' || !Array.isArray(scope.value) || scope.value.length === 0) {
    throw new GrantAuditError('scope_must_be_explicitly_listed');
  }
  const seen = new Set();
  for (const pair of scope.value) {
    if (!Array.isArray(pair) || pair.length !== 2 ||
        !pair.every(part => typeof part === 'string' && part.length > 0)) {
      throw new GrantAuditError('invalid_scope_function');
    }
    if (seen.has(functionKey(pair))) throw new GrantAuditError('duplicate_scope_function');
    seen.add(functionKey(pair));
  }
  return scope.value.map(([zome, fn]) => [zome, fn]);
}

// One single-function grant input per permitted function, all bound to the
// same secret and the same (only) assignee. No grant ever lists two functions.
export function singleFunctionGrantInputs(scope, capSecret, signingKey) {
  if (!(capSecret instanceof Uint8Array) || capSecret.length !== 64) throw new GrantAuditError('invalid_cap_secret');
  if (!(signingKey instanceof Uint8Array) || signingKey.length !== 39) throw new GrantAuditError('invalid_signing_key');
  return listedScopeFunctions(scope).map(pair => ({
    tag: SIGNING_GRANT_TAG,
    functions: { type: 'listed', value: [pair] },
    access: { type: 'assigned', value: { secret: capSecret, assignees: [signingKey] } }
  }));
}

// Replacement for AdminWebsocket.authorizeSigningCredentials(cell, scope).
// Returns the credentials (same shape as @holochain/client's) and the grant
// action hashes. A partially created credential is revoked before rethrowing.
export async function authorizeRevocableSigningCredentials(admin, cellId, scope) {
  const [keyPair, signingKey] = await generateSigningKeyPair();
  const capSecret = await randomCapSecret();
  const inputs = singleFunctionGrantInputs(scope, capSecret, signingKey);
  const actionHashes = [];
  try {
    for (const cap_grant of inputs) {
      const actionHash = await admin.grantZomeCallCapability({ cell_id: cellId, cap_grant });
      if (!(actionHash instanceof Uint8Array) || actionHash.length !== 39) throw new GrantAuditError('grant_action_hash_missing');
      actionHashes.push(actionHash);
    }
  } catch (error) {
    for (const action_hash of actionHashes) {
      try { await admin.revokeZomeCallCapability({ cell_id: cellId, action_hash }); } catch {}
    }
    throw error;
  }
  const credentials = { capSecret, keyPair, signingKey };
  setSigningCredentials(cellId, credentials);
  return { credentials, actionHashes };
}

// Holochain 0.7.0 ListCapabilityGrants is desensitised (no secrets) and its
// include_revoked:false mode returns NO grants at all, so callers must list
// with include_revoked:true and filter revoked_at here. Returns every grant of
// this tag on this cell that is assigned to the signing key.
export function findSignerGrants(groups, cellId, signingKey) {
  if (!Array.isArray(groups)) throw new GrantAuditError('unexpected_grant_listing');
  const active = [], revoked = [];
  for (const group of groups) {
    if (!Array.isArray(group) || group.length !== 2 || !Array.isArray(group[1])) {
      throw new GrantAuditError('unexpected_grant_listing');
    }
    const [cell, grants] = group;
    if (!sameCell(cell, cellId)) continue;
    for (const item of grants) {
      const grant = item?.cap_grant;
      if (grant?.tag !== SIGNING_GRANT_TAG) continue;
      const access = grant.access, assignees = access?.assignees;
      if (!Array.isArray(assignees) || !assignees.some(key => sameBytes(key, signingKey))) continue;
      if (typeof access.access_type !== 'string' || access.access_type.toLowerCase() !== 'assigned') {
        throw new GrantAuditError('matching_signer_unrecognised_access_type');
      }
      if (assignees.length !== 1) throw new GrantAuditError('signer_grant_has_extra_assignees');
      if (!(item.action_hash instanceof Uint8Array) || item.action_hash.length !== 39) {
        throw new GrantAuditError('invalid_action_hash');
      }
      (item.revoked_at == null ? active : revoked).push(item);
    }
  }
  return { active, revoked };
}

// Every active grant of a revocable credential lists exactly one function, no
// function is granted twice, and together they equal the expected scope.
// A grant listing several functions is the legacy (pre-fix) shape, which the
// 0.7.0 conductor cannot reliably revoke: it is reported, never revoked.
export function assertRevocableSignerGrants(active, expectedScope) {
  if (!Array.isArray(active) || active.length === 0) throw new GrantAuditError('no_active_signing_key_match');
  const expected = new Set(listedScopeFunctions(expectedScope).map(functionKey));
  const granted = new Set();
  for (const item of active) {
    const functions = item.cap_grant?.functions;
    if (functions?.type !== 'listed' || !Array.isArray(functions.value)) {
      throw new GrantAuditError('signer_grant_not_explicitly_listed');
    }
    if (functions.value.length !== 1) throw new GrantAuditError('legacy_multi_function_grant_not_revocable');
    const key = functionKey(functions.value[0]);
    if (granted.has(key)) throw new GrantAuditError('duplicate_signer_function_grant');
    granted.add(key);
  }
  if (granted.size !== expected.size || [...granted].some(key => !expected.has(key))) {
    throw new GrantAuditError('signer_scope_mismatch');
  }
  return [...granted].sort();
}

// True when Holochain 0.7.0's admin revocation names the grant's own entry:
// GrantedFunctions::All, or a Listed set with exactly one function. A Listed
// set of two or more functions is re-hashed in a randomised order on revoke.
export function isRuntimeRevocableGrant(item) {
  const functions = item?.cap_grant?.functions;
  return functions?.type === 'all' ||
    (functions?.type === 'listed' && Array.isArray(functions.value) && functions.value.length === 1);
}

// An existing credential (any scope, e.g. a Sprint 6 'all' grant) may be
// rotated only if every one of its active grants is runtime-revocable.
export function assertRuntimeRevocable(active) {
  if (!Array.isArray(active) || active.length === 0) throw new GrantAuditError('no_active_signing_key_match');
  for (const item of active) {
    if (!isRuntimeRevocableGrant(item)) throw new GrantAuditError('legacy_multi_function_grant_not_revocable');
  }
  return active;
}

// Revoke every active grant of a verified revocable credential, then require
// each one to be reported revoked. Runtime denial must still be verified by
// the caller with isCapabilityDenial(): the listing alone is not proof.
export async function revokeSignerGrants(admin, cellId, active, listGrants) {
  assertRuntimeRevocable(active);
  for (const item of active) await admin.revokeZomeCallCapability({ cell_id: cellId, action_hash: item.action_hash });
  const after = await listGrants();
  const byHash = new Map(after.filter(([cell]) => sameCell(cell, cellId))
    .flatMap(([, grants]) => grants).map(g => [b64(g.action_hash), g]));
  for (const item of active) {
    if (byHash.get(b64(item.action_hash))?.revoked_at == null) throw new GrantAuditError('grant_not_reported_revoked');
  }
}

// The ONLY outcome that proves a revoked credential is refused: the conductor's
// ZomeCallUnauthorized response for reason BadCapGrant. Timeouts, transport
// errors, resets, malformed responses, BadNonce or BlockedProvenance do not.
export function isCapabilityDenial(error) {
  return error?.name === 'zome_call_unauthorized' &&
    /^Call was not authorized with reason BadCapGrant\b/.test(String(error?.message ?? ''));
}
