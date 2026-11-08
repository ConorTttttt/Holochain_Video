import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeAgentPubKey, fakeDnaHash, encodeHashToBase64 } from '@holochain/client';
import { parseCatalogueAuthFile, installLocalSigningGrant } from '../src/core/catalogue-auth.js';

const cell=[await fakeDnaHash(1),await fakeAgentPubKey(2)];
const as64=n=>Buffer.from(new Uint8Array(n).fill(7)).toString('base64');
const sample=()=>({
  schema:'holochain-video.local-app-auth.v1', appId:'video_catalogue', port:65001,
  token:'only-local-app-token',cellId:cell.map(encodeHashToBase64),
  credentials:{
    capSecret:as64(64), signingKey:as64(39),
    keyPair:{publicKey:as64(32),privateKey:as64(64)}
  }
});
test('local app signing grant import validates private key sizes and cell identity',()=>{
  let installed=false;
  const parsed=parseCatalogueAuthFile(sample());
  installLocalSigningGrant(parsed,cell,(_c,cred)=>{installed=cred.keyPair.privateKey.length===64;});
  assert.equal(installed,true);
  const tampered={...parsed,cellId:['NOT_THE_EXPECTED_DNA_KEY',parsed.cellId[1]]};
  assert.throws(()=>installLocalSigningGrant(tampered,cell,()=>{}),/different/);
  assert.throws(()=>parseCatalogueAuthFile({...sample(),token:'x'}),/auth/);
});
test('rejects malformed grants rather than importing arbitrary credentials',()=>{
  assert.throws(()=>parseCatalogueAuthFile({...sample(),credentials:{}}),/missing/);
  const bad=sample();bad.credentials.keyPair.privateKey=as64(3);
  assert.throws(()=>parseCatalogueAuthFile(bad),/private signing key|lengths/);
});
