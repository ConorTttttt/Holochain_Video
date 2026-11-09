import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fakeAgentPubKey, fakeDnaHash } from '@holochain/client';
import { restrictAdminOrigins, hardenSandbox } from '../scripts/harden-catalogue-sandbox.mjs';
import { findOldGrant } from '../scripts/rotate-catalogue-grant.mjs';
import { assertOfflineCatalogueTestNetwork, assertLoopbackNamespace } from '../scripts/catalogue-test-network.mjs';
import { isAccidentalSyntheticReceipt, auditCandidates } from '../scripts/audit-synthetic-uploads.mjs';

test('admin origin hardener preserves all other sandbox settings and fails closed', async () => {
  const yaml=`admin_interfaces:
  - driver:
      type: websocket
      port: 65000
      danger_bind_addr: ~
      allowed_origins: '*'
network:
  bootstrap_url: ~
  relay_url: ~
`;
  const result=restrictAdminOrigins(yaml);
  assert.match(result,/allowed_origins: 'http:\/\/127\.0\.0\.1:5173'/);
  assert.ok(result.includes('port: 65000'));
  assert.ok(result.includes('bootstrap_url: ~'));
  assert.doesNotMatch(result,/allowed_origins: '\*'/);
  assert.throws(()=>restrictAdminOrigins(yaml.replace("admin_interfaces:",'other:')),/admin_interfaces/);
  assert.throws(()=>restrictAdminOrigins(yaml.replace("'*'", "'http://127.0.0.1:5173'")),/exactly one/);
  assert.throws(()=>restrictAdminOrigins(yaml.replace('network:',"allowed_origins: '*'\nnetwork:")),/exactly one/);
  const root=mkdtempSync(join(tmpdir(),'catalogue-hardening-'));
  try {
    const sandbox=join(root,'sandbox');
    const configRoot=join(root,'config');
    mkdirSync(sandbox);mkdirSync(configRoot);
    writeFileSync(join(sandbox,'.hc'),configRoot+'\n');
    writeFileSync(join(configRoot,'conductor-config.yaml'),yaml);
    const report=await hardenSandbox({sandbox,apply:false});
    assert.equal(report.preview,true);
    assert.equal(readFileSync(join(configRoot,'conductor-config.yaml'),'utf8'),yaml);
  } finally {rmSync(root,{recursive:true,force:true});}
});

test('Holochain 0.7.0 grant audit matches actual desensitized CapAccessInfo, not grant input shape', async () => {
  const dna=await fakeDnaHash(3),agent=await fakeAgentPubKey(4);
  const signingKey=await fakeAgentPubKey(5);
  const otherSigner=await fakeAgentPubKey(6);
  const credentials={capSecret:new Uint8Array(64).fill(7),signingKey};
  // Holochain 0.7.0: secrets are redacted and CapAccessInfo is a struct:
  // {access_type: 'Assigned', assignees: [AgentPubKey]}. Not the input
  // CapAccess enum's {type:'assigned', value:{secret, assignees}}.
  const old={cap_grant:{tag:'zome-call-signing-key',
    access:{access_type:'Assigned',assignees:[signingKey]},
    functions:{type:'all'}},action_hash:new Uint8Array(39).fill(10)};
  const unrelated={...old,cap_grant:{...old.cap_grant,access:{
    access_type:'Assigned',assignees:[otherSigner]}}};
  assert.equal(findOldGrant([[[dna,agent],[unrelated,old]]],[dna,agent],credentials),old);
  const lowercase={...old,cap_grant:{...old.cap_grant,access:{
    access_type:'assigned',assignees:[signingKey]}}};
  assert.equal(findOldGrant([[[dna,agent],[lowercase]]],[dna,agent],credentials),lowercase);
  const uppercase={...old,cap_grant:{...old.cap_grant,access:{
    access_type:'ASSIGNED',assignees:[signingKey]}}};
  assert.equal(findOldGrant([[[dna,agent],[uppercase]]],[dna,agent],credentials),uppercase);
  const unknown={...old,cap_grant:{...old.cap_grant,access:{
    access_type:'Unknown',assignees:[signingKey]}}};
  assert.throws(()=>findOldGrant([[[dna,agent],[unknown]]],[dna,agent],credentials),
    /matching_signer_unrecognised_access_type/);

  assert.equal(findOldGrant([[[dna,agent],[{...old,revoked_at:123},old]]],[dna,agent],credentials),old);
  assert.throws(()=>findOldGrant([[[dna,agent],[old,old]]],[dna,agent],credentials),/ambiguous_signing_key_match/);
  assert.throws(()=>findOldGrant([[[dna,agent],[{...old,revoked_at:123}]]],[dna,agent],credentials),/no_active_signing_key_match/);
  assert.throws(()=>findOldGrant([[[dna,agent],[unrelated]]],[dna,agent],credentials),/no_active_signing_key_match/);
  assert.throws(()=>findOldGrant([[[dna,agent],[{...old,action_hash:new Uint8Array(10)}]]],[dna,agent],credentials),/invalid_action_hash/);
  assert.throws(()=>findOldGrant({},[dna,agent],credentials),/unexpected_grant_listing/);
  assert.throws(()=>findOldGrant([[[dna,agent],[{...old,cap_grant:{
    ...old.cap_grant,access:{type:'assigned',value:{secret:credentials.capSecret,assignees:[signingKey]}}
  }}]]],[dna,agent],credentials),/no_active_signing_key_match/);
  assert.throws(()=>findOldGrant([[[dna,agent],[{...old,cap_grant:{
    ...old.cap_grant,access:{access_type:'Transferable',assignees:[signingKey]}
  }}]]],[dna,agent],credentials),/matching_signer_unrecognised_access_type/);
  assert.throws(()=>findOldGrant([[[dna,agent],[{...old,cap_grant:{
    ...old.cap_grant,tag:'another-grant'
  }}]]],[dna,agent],credentials),/no_active_signing_key_match/);
});

test('upload audit identifies only hash-matching Nov 8 synthetic fixtures without touching files', async () => {
  const root=mkdtempSync(join(tmpdir(),'catalogue-upload-audit-'));
  try {
    const receipts=join(root,'receipts'),raw=join(root,'raw');
    mkdirSync(receipts);mkdirSync(raw);
    const id='a'.repeat(32),bytes=Buffer.alloc(1209900,3);
    const receipt={schema:'holochain-video.ingest-receipt.v1',id,
      state:'quarantined',bytes:bytes.length,title:'Synthetic video test',
      processedAt:'2026-11-08T18:57:13.000Z',
      sha256:createHash('sha256').update(bytes).digest('hex'),
      published:false,rightsVerified:false,transcodeStarted:false};
    writeFileSync(join(raw,id),bytes);
    writeFileSync(join(receipts,id+'.json'),JSON.stringify(receipt));
    assert.equal(isAccidentalSyntheticReceipt(receipt,id),true);
    assert.equal((await auditCandidates(root)).length,1);
    assert.equal((await auditCandidates(root))[0].id,id);
    assert.equal(isAccidentalSyntheticReceipt({...receipt,title:'Actual user film'},id),false);
    assert.equal(isAccidentalSyntheticReceipt({...receipt,processedAt:'2026-11-09T18:57:00Z'},id),false);
    assert.equal(isAccidentalSyntheticReceipt({...receipt,published:true},id),false);
    writeFileSync(join(raw,id),Buffer.alloc(1209900,4));
    await assert.rejects(auditCandidates(root),/SHA-256/);
  } finally {rmSync(root,{recursive:true,force:true});}
});

test('two-agent destructive test script refuses use without explicit offline guard', () => {
  const result=spawnSync(process.execPath,['scripts/test-two-agent-catalogue.mjs',
    '--admin','65000','--app','65001'],{encoding:'utf8',timeout:15000});
  assert.notEqual(result.status,0);
  assert.ok(!result.stdout.includes('PASS:'));
});

test('two-agent harness requires explicit disconnected localhost bootstrap and relay', () => {
  const config = `network:
  bootstrap_url: 'http://127.0.0.1:9/'
  relay_url: 'http://127.0.0.1:9/'
  advanced: ~
`;
  assert.equal(assertOfflineCatalogueTestNetwork(config),true);
  for (const key of ['bootstrap_url','relay_url']) {
    assert.throws(()=>assertOfflineCatalogueTestNetwork(
      config.replace(key+": 'http://127.0.0.1:9/'",
        key+": https://dev-test-bootstrap2.holochain.org")),
      /public bootstrap\/relay refused/);
    assert.throws(()=>assertOfflineCatalogueTestNetwork(
      config.replace(key+": 'http://127.0.0.1:9/'",
        key+": https://127.0.0.1:9/")),
      /public bootstrap\/relay refused/);
  }
  assert.throws(()=>assertOfflineCatalogueTestNetwork(
    config.replace('  relay_url:', '  relay_url: http://127.0.0.1:9/\n  relay_url:')),
    /expected exactly one relay_url/);
  assert.throws(()=>assertOfflineCatalogueTestNetwork(
    config.replace('advanced: ~','advanced:\n    irohTransport: {}')),
    /advanced network overrides are not allowed/);
  assert.throws(()=>assertOfflineCatalogueTestNetwork('not a network config'),
    /network section missing/);
});


test('offline guard accepts only the approved literal plaintext flag with pinned endpoints',()=>{
  const base="network:\n  bootstrap_url: 'http://127.0.0.1:9/'\n  relay_url: 'http://127.0.0.1:9/'\n";
  for(const value of ['  advanced: null','  advanced: ~',
    '  advanced: { irohTransport: { relayAllowPlainText: true } }',
    '  advanced: {"irohTransport":{"relayAllowPlainText":true}}',
    '  advanced:\n    irohTransport:\n      relayAllowPlainText: true']) {
    assert.equal(assertOfflineCatalogueTestNetwork(base+value+'\n'),true);
  }
  for(const value of ['{}','[]','false','{irohTransport:{relayAllowPlainText:false}}',
    '{irohTransport:{relayAllowPlainText:"true"}}',
    '{irohTransport:{relayAllowPlainText:true,relayUrl:"https://public.invalid"}}',
    '{irohTransport:{relayAllowPlainText:true},coreBootstrap:{serverUrl:"https://public.invalid"}}',
    '{irohTransport:{relayAllowPlainText:true},irohTransport:{relayAllowPlainText:true}}',
    '*policy','&policy {irohTransport:{relayAllowPlainText:true}}',
    '{"iroh Transport":{"relayAllowPlainText":true}}']) {
    assert.throws(()=>assertOfflineCatalogueTestNetwork(base+'  advanced: '+value+'\n'),/advanced network overrides/);
  }
  for(const suffix of ['\n  advanced: null','\n      relayUrl: https://public.invalid','\n    coreBootstrap: {}']) {
    assert.throws(()=>assertOfflineCatalogueTestNetwork(base+'  advanced:\n    irohTransport:\n      relayAllowPlainText: true'+suffix+'\n'),/advanced network overrides/);
  }
  for(const url of ['https://127.0.0.1:9/','http://127.0.0.1:9','http://localhost:9/','http://127.0.0.1:9/#x','https://public.invalid/']) {
    assert.throws(()=>assertOfflineCatalogueTestNetwork((base+'  advanced: {irohTransport: {relayAllowPlainText: true}}').replace('relay_url: \'http://127.0.0.1:9/\'','relay_url: '+url)),/public bootstrap\/relay refused/);
  }
  assert.throws(()=>assertOfflineCatalogueTestNetwork(base+'  advanced: null\nnetwork:\n  advanced: null'),/network section missing or duplicated/);
});
test('real-agent execution requires a verified new loopback-only namespace',()=>{
  const good={network:'net:[123]',parentNetwork:'net:[456]',interfaces:[{ifname:'lo',flags:['UP','LOOPBACK']}],routesV4:'',routesV6:''};
  assert.equal(assertLoopbackNamespace(good),true);
  for(const change of [{parentNetwork:undefined},{parentNetwork:good.network},{interfaces:[]},
    {interfaces:[...good.interfaces,{ifname:'eth0',flags:['UP']}]},{interfaces:[{ifname:'lo',flags:[]}]},
    {routesV4:'default via 10.0.0.1'},{routesV6:'default via fe80::1'}]) {
    assert.throws(()=>assertLoopbackNamespace({...good,...change}),/loopback-only network namespace/);
  }
});
