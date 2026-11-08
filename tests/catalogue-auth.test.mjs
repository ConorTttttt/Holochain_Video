import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeAgentPubKey, fakeDnaHash, encodeHashToBase64 } from '@holochain/client';
import { parseCatalogueAuthFile, parseAppAuthToken, installLocalSigningGrant } from '../src/core/catalogue-auth.js';

const cell=[await fakeDnaHash(1),await fakeAgentPubKey(2)];
const as64=n=>Buffer.from(new Uint8Array(n).fill(7)).toString('base64');
const sample=()=>({
  schema:'holochain-video.local-app-auth.v1', appId:'video_catalogue', port:65001,
  token:Array.from({length:32},(_,i)=>i),cellId:cell.map(encodeHashToBase64),
  credentials:{
    capSecret:as64(64), signingKey:as64(39),
    keyPair:{publicKey:as64(32),privateKey:as64(64)}
  }
});
test('local app signing grant import validates private key sizes and cell identity',async()=>{
  let installed=false;
  const parsed=parseCatalogueAuthFile(sample());
  installLocalSigningGrant(parsed,cell,(_c,cred)=>{installed=cred.keyPair.privateKey.length===64;});
  assert.equal(installed,true);
  const wrongDna=await fakeDnaHash(3);
  assert.throws(()=>installLocalSigningGrant(parsed,[wrongDna,cell[1]],()=>{}),/different/);
  assert.throws(()=>parseCatalogueAuthFile({...sample(),token:'x'}),/auth/);
});
test('rejects malformed grants rather than importing arbitrary credentials',()=>{
  assert.throws(()=>parseCatalogueAuthFile({...sample(),credentials:{}}),/missing/);
  const bad=sample();bad.credentials.keyPair.privateKey=as64(3);
  assert.throws(()=>parseCatalogueAuthFile(bad),/Invalid private signing key|Invalid signing key length/);
});

test('Holochain App API tokens remain byte arrays, and manual base64 decodes to the same bytes',()=>{
  const bytes=sample().token;
  const token=Buffer.from(bytes).toString('base64');
  assert.deepEqual(parseCatalogueAuthFile(sample()).token,bytes);
  assert.deepEqual(parseAppAuthToken(token),bytes);
  for(const invalid of [null,{},'not-base64',[],[1,2,3],[...bytes.slice(0,31),256],[...bytes.slice(0,31),-1]]) {
    assert.throws(()=>parseAppAuthToken(invalid),/authentication token/);
  }
});

test('schema, key, secret and cell failures are reported separately without leaking values',()=>{
  const cases=[
    [s=>{s.schema='x';},/Invalid authentication schema.*schema identifier/],
    [s=>{s.appId='other';},/appId/],
    [s=>{s.port='65001';},/port/],
    [s=>{s.cellId=['a','b'];},/cellId/],
    [s=>{delete s.token;},/token is missing/],
    [s=>{s.credentials.keyPair.publicKey=as64(31);},/Invalid signing key length/],
    [s=>{s.credentials.capSecret=as64(32);},/Invalid capability secret length/],
    [s=>{delete s.credentials.capSecret;},/capability secret/]
  ];
  for(const [mutate,re] of cases){
    const s=sample();mutate(s);
    assert.throws(()=>parseCatalogueAuthFile(s),re);
    try{parseCatalogueAuthFile(s);}catch(e){assert.doesNotMatch(e.message,/AAAA|BwcH/);}
  }
});
