import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeAgentPubKey, fakeDnaHash, fakeActionHash, getSigningCredentials, HolochainError } from '@holochain/client';
import { catalogueGrantScope } from '../scripts/catalogue-grant-scope.mjs';
import { SIGNING_GRANT_TAG, GrantAuditError, listedScopeFunctions, singleFunctionGrantInputs,
  authorizeRevocableSigningCredentials, findSignerGrants, assertRevocableSignerGrants,
  revokeSignerGrants, isCapabilityDenial, isRuntimeRevocableGrant, assertRuntimeRevocable } from '../scripts/catalogue-signing-grant.mjs';
import { auditOldSigner } from '../scripts/rotate-catalogue-grant.mjs';

const key = (zome, fn) => zome + '::' + fn;
const scopeKeys = scope => scope.value.map(([z, f]) => key(z, f)).sort();

// Desensitised Holochain 0.7.0 CapGrantInfo, as returned by ListCapabilityGrants.
const info = (signingKey, functions, actionHash, revoked_at = null) => ({
  cap_grant: { tag: SIGNING_GRANT_TAG, functions,
    access: { access_type: 'Assigned', assignees: [signingKey] } },
  action_hash: actionHash, created_at: 1, revoked_at });
const single = pair => ({ type: 'listed', value: [pair] });

test('every revocable grant lists exactly one function; together they equal the exact role scope', () => {
  const secret = new Uint8Array(64).fill(1), signer = new Uint8Array(39).fill(2);
  for (const reviewer of [false, true]) {
    const scope = catalogueGrantScope(reviewer);
    const inputs = singleFunctionGrantInputs(scope, secret, signer);
    assert.equal(inputs.length, reviewer ? 7 : 6);
    for (const grant of inputs) {
      assert.equal(grant.tag, SIGNING_GRANT_TAG);
      assert.equal(grant.functions.type, 'listed');
      assert.equal(grant.functions.value.length, 1, 'a multi-function grant cannot be revoked by Holochain 0.7.0');
      assert.equal(grant.access.type, 'assigned');
      assert.equal(grant.access.value.secret, secret);
      assert.deepEqual(grant.access.value.assignees, [signer]);
    }
    assert.deepEqual(inputs.map(g => key(...g.functions.value[0])).sort(), scopeKeys(scope));
  }
  assert.ok(!singleFunctionGrantInputs(catalogueGrantScope(false), secret, signer)
    .some(g => g.functions.value[0][1] === 'submit_rights_review'));
});

test('revocable scope input is refused unless explicitly listed, non-empty and duplicate-free', () => {
  const secret = new Uint8Array(64), signer = new Uint8Array(39);
  for (const [scope, code] of [[{ type: 'all' }, /scope_must_be_explicitly_listed/],
    [{ type: 'listed', value: [] }, /scope_must_be_explicitly_listed/],
    [{ type: 'listed', value: [['video_catalogue']] }, /invalid_scope_function/],
    [{ type: 'listed', value: [['video_catalogue', '']] }, /invalid_scope_function/],
    [{ type: 'listed', value: [['z', 'f'], ['z', 'f']] }, /duplicate_scope_function/]]) {
    assert.throws(() => singleFunctionGrantInputs(scope, secret, signer), code);
  }
  assert.throws(() => singleFunctionGrantInputs(catalogueGrantScope(), new Uint8Array(32), signer), /invalid_cap_secret/);
  assert.throws(() => singleFunctionGrantInputs(catalogueGrantScope(), secret, new Uint8Array(32)), /invalid_signing_key/);
  assert.deepEqual(listedScopeFunctions(catalogueGrantScope(true)), catalogueGrantScope(true).value);
});

test('authorisation issues one grant per function with one shared secret and signer, then installs it', async () => {
  const cell = [await fakeDnaHash(1), await fakeAgentPubKey(2)];
  const granted = [];
  const admin = {
    grantZomeCallCapability: async ({ cell_id, cap_grant }) => {
      assert.equal(cell_id, cell); granted.push(cap_grant); return fakeActionHash(granted.length);
    },
    revokeZomeCallCapability: async () => assert.fail('nothing to roll back')
  };
  const { credentials, actionHashes } = await authorizeRevocableSigningCredentials(admin, cell, catalogueGrantScope(true));
  assert.equal(granted.length, 7);
  assert.equal(actionHashes.length, 7);
  assert.ok(granted.every(g => g.functions.value.length === 1));
  assert.ok(granted.every(g => g.access.value.secret === credentials.capSecret));
  assert.ok(granted.every(g => g.access.value.assignees.length === 1 && g.access.value.assignees[0] === credentials.signingKey));
  assert.equal(credentials.capSecret.length, 64);
  assert.equal(credentials.signingKey.length, 39);
  assert.equal(getSigningCredentials(cell), credentials);
});

test('a partially issued credential is revoked before the error is rethrown', async () => {
  const cell = [await fakeDnaHash(3), await fakeAgentPubKey(4)];
  const created = [], revoked = [];
  const admin = {
    grantZomeCallCapability: async () => {
      if (created.length === 3) throw new Error('conductor refused grant');
      const hash = await fakeActionHash(10 + created.length); created.push(hash); return hash;
    },
    revokeZomeCallCapability: async ({ cell_id, action_hash }) => { assert.equal(cell_id, cell); revoked.push(action_hash); }
  };
  await assert.rejects(authorizeRevocableSigningCredentials(admin, cell, catalogueGrantScope(false)), /conductor refused grant/);
  assert.deepEqual(revoked, created);
  assert.equal(getSigningCredentials(cell), undefined, 'a failed credential is never installed');
});

test('signer audit uses the desensitised 0.7.0 listing, separates revoked grants and fails closed', async () => {
  const dna = await fakeDnaHash(5), agent = await fakeAgentPubKey(6), cell = [dna, agent];
  const signer = await fakeAgentPubKey(7), other = await fakeAgentPubKey(8);
  const grants = await Promise.all(catalogueGrantScope(true).value.map(async (pair, i) => info(signer, single(pair), await fakeActionHash(20 + i))));
  const old = info(signer, single(['video_catalogue', 'my_agent_key']), await fakeActionHash(40), 99);
  const foreign = info(other, single(['video_catalogue', 'my_agent_key']), await fakeActionHash(41));
  const otherCell = [await fakeDnaHash(9), agent];
  const listing = [[cell, [...grants, old, foreign]], [otherCell, [info(signer, single(['video_catalogue', 'my_agent_key']), await fakeActionHash(42))]]];
  const { active, revoked } = findSignerGrants(listing, cell, signer);
  assert.equal(active.length, 7);
  assert.deepEqual(revoked, [old]);
  assert.deepEqual(assertRevocableSignerGrants(active, catalogueGrantScope(true)), scopeKeys(catalogueGrantScope(true)));
  assert.equal(auditOldSigner(listing, cell, { signingKey: signer }).active.length, 7);

  const withAccess = access_type => [[cell, [{ ...grants[0], cap_grant: { ...grants[0].cap_grant, access: { access_type, assignees: [signer] } } }]]];
  assert.equal(findSignerGrants(withAccess('assigned'), cell, signer).active.length, 1);
  assert.throws(() => findSignerGrants(withAccess('Transferable'), cell, signer), /matching_signer_unrecognised_access_type/);
  assert.throws(() => findSignerGrants([[cell, [{ ...grants[0], cap_grant: { ...grants[0].cap_grant,
    access: { access_type: 'Assigned', assignees: [signer, other] } } }]]], cell, signer), /signer_grant_has_extra_assignees/);
  assert.throws(() => findSignerGrants([[cell, [{ ...grants[0], action_hash: new Uint8Array(4) }]]], cell, signer), /invalid_action_hash/);
  assert.throws(() => findSignerGrants({}, cell, signer), /unexpected_grant_listing/);
  assert.throws(() => findSignerGrants([[cell]], cell, signer), /unexpected_grant_listing/);
  assert.deepEqual(findSignerGrants([[cell, [{ ...grants[0], cap_grant: { ...grants[0].cap_grant, tag: 'other' } }]]], cell, signer).active, []);
});

test('legacy multi-function, partial, broadened or duplicated signer grants are never accepted for revocation', async () => {
  const signer = await fakeAgentPubKey(10);
  const reviewer = catalogueGrantScope(true), publisher = catalogueGrantScope(false);
  const set = async scope => Promise.all(scope.value.map(async (pair, i) => info(signer, single(pair), await fakeActionHash(60 + i))));
  const legacy = [info(signer, reviewer, await fakeActionHash(50))];
  assert.throws(() => assertRevocableSignerGrants(legacy, reviewer), /legacy_multi_function_grant_not_revocable/);
  assert.throws(() => assertRevocableSignerGrants([], reviewer), /no_active_signing_key_match/);
  const rev = await set(reviewer), pub = await set(publisher);
  const probe = info(signer, single(['authority_probe', 'raw_record']), await fakeActionHash(70));
  const all = info(signer, { type: 'all' }, await fakeActionHash(71));
  assert.deepEqual(assertRevocableSignerGrants(rev, reviewer), scopeKeys(reviewer));
  assert.throws(() => assertRevocableSignerGrants(rev.slice(1), reviewer), /signer_scope_mismatch/);
  assert.throws(() => assertRevocableSignerGrants(rev, publisher), /signer_scope_mismatch/);
  assert.throws(() => assertRevocableSignerGrants([...pub, pub[0]], publisher), /duplicate_signer_function_grant/);
  assert.throws(() => assertRevocableSignerGrants([...pub, probe], publisher), /signer_scope_mismatch/);
  assert.throws(() => assertRevocableSignerGrants([all], publisher), /signer_grant_not_explicitly_listed/);
});

test('rotation accepts only old grants the 0.7.0 conductor can revoke: all-functions or exactly one function', async () => {
  const signer = await fakeAgentPubKey(16), dna = await fakeDnaHash(11), agent = await fakeAgentPubKey(12), cell = [dna, agent];
  const sprint6All = info(signer, { type: 'all' }, await fakeActionHash(72));
  const one = info(signer, single(['video_catalogue', 'my_agent_key']), await fakeActionHash(73));
  const three = info(signer, { type: 'listed', value: catalogueGrantScope().value.slice(0, 3) }, await fakeActionHash(74));
  const legacy = info(signer, catalogueGrantScope(true), await fakeActionHash(75));
  assert.equal(isRuntimeRevocableGrant(sprint6All), true);
  assert.equal(isRuntimeRevocableGrant(one), true);
  assert.equal(isRuntimeRevocableGrant(three), false);
  assert.equal(isRuntimeRevocableGrant(legacy), false);
  assert.equal(isRuntimeRevocableGrant({ cap_grant: { functions: { type: 'listed', value: [] } } }), false);
  assert.deepEqual(auditOldSigner([[cell, [sprint6All]]], cell, { signingKey: signer }).active, [sprint6All]);
  assert.deepEqual(auditOldSigner([[cell, [one]]], cell, { signingKey: signer }).active, [one]);
  for (const grants of [[legacy], [three], [one, three]]) {
    assert.throws(() => auditOldSigner([[cell, grants]], cell, { signingKey: signer }), /legacy_multi_function_grant_not_revocable/);
  }
  assert.throws(() => auditOldSigner([[cell, [{ ...one, revoked_at: 3 }]]], cell, { signingKey: signer }), /no_active_signing_key_match/);
  assert.throws(() => assertRuntimeRevocable([]), /no_active_signing_key_match/);
});

test('revocation revokes every grant of the signer, requires each to be reported revoked, and never touches legacy grants', async () => {
  const cell = [await fakeDnaHash(13), await fakeAgentPubKey(14)], signer = await fakeAgentPubKey(15);
  const active = await Promise.all(catalogueGrantScope(false).value.map(async (pair, i) => info(signer, single(pair), await fakeActionHash(80 + i))));
  const revoked = [];
  const admin = { revokeZomeCallCapability: async ({ cell_id, action_hash }) => { assert.equal(cell_id, cell); revoked.push(action_hash); } };
  const listing = mark => async () => [[cell, active.map(g => ({ ...g, revoked_at: mark(g) ? 5 : null }))]];
  await revokeSignerGrants(admin, cell, active, listing(() => true));
  assert.deepEqual(revoked, active.map(g => g.action_hash));
  await assert.rejects(revokeSignerGrants(admin, cell, active, listing(g => g !== active[3])), /grant_not_reported_revoked/);
  revoked.length = 0;
  const legacy = info(signer, catalogueGrantScope(true), await fakeActionHash(99));
  await assert.rejects(revokeSignerGrants(admin, cell, [...active, legacy], listing(() => true)),
    /legacy_multi_function_grant_not_revocable/);
  assert.equal(revoked.length, 0, 'legacy grants are refused before any revocation is written');
});

test('only the conductor BadCapGrant refusal counts as a revoked credential', () => {
  const unauthorized = reason => new HolochainError('zome_call_unauthorized',
    `Call was not authorized with reason ${reason}, cap secret Some(CapSecret([1, 2])) to call the function my_agent_key in zome video_catalogue`);
  assert.equal(isCapabilityDenial(unauthorized('BadCapGrant')), true);
  for (const error of [unauthorized('BadNonce("expired")'), unauthorized('BlockedProvenance'),
    new Error('Request timed out in 20000 ms: call_zome'), new HolochainError('WebsocketClosedError', 'Websocket closed with pending requests'),
    Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:65211'), { code: 'ECONNREFUSED' }),
    new HolochainError('ribosome_error', 'BadCapGrant mentioned by a guest error'), new Error('zome_call_unauthorized BadCapGrant'),
    { name: 'CatalogueError', code: 'grant_rejected', message: 'The conductor rejected the signing grant' },
    new HolochainError('zome_call_unauthorized', 'malformed'), undefined, null]) {
    assert.equal(isCapabilityDenial(error), false, String(error?.message));
  }
});

test('GrantAuditError is shared by the rotation script so audit failures keep their code', async () => {
  const rotation = await import('../scripts/rotate-catalogue-grant.mjs');
  assert.equal(rotation.GrantAuditError, GrantAuditError);
});
