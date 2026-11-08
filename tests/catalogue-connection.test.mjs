import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalConductorPort, selectVideoCatalogueCell,
  connectVideoCatalogue, catalogueZomeCall } from '../src/core/catalogue-connection.js';
import { CellType, fakeAgentPubKey, fakeDnaHash } from '@holochain/client';

const agent = await fakeAgentPubKey(12);
const dna = await fakeDnaHash(23);
const info = {
  installed_app_id:'video_catalogue',
  agent_pub_key:agent,
  cell_info:{ video_catalogue:[
    {type: CellType.Provisioned, value:{cell_id:[dna, agent]}}
  ]}
};
test('rejects remote app addresses, invalid ports, wrong hApp role', async () => {
  assert.equal(parseLocalConductorPort('65001'),65001);
  assert.throws(()=>parseLocalConductorPort('example.com:65001'),/port/);
  assert.throws(()=>parseLocalConductorPort('22'),/port/);
  assert.throws(()=>selectVideoCatalogueCell({...info,installed_app_id:'unrelated'}),/video_catalogue app/);
  assert.throws(()=>selectVideoCatalogueCell({cell_info:{},installed_app_id:'video_catalogue'}),/role/);
  const wrongAgent=await fakeAgentPubKey(13);
  assert.throws(()=>selectVideoCatalogueCell({...info,agent_pub_key:wrongAgent}),/cell agent differs/);
  assert.deepEqual(selectVideoCatalogueCell(info).agent,agent);
});
test('connects using app authentication token and uses agent identity from conductor, not UI input', async () => {
  let passed, call;
  const fake = {
    appInfo:async()=>info,
    callZome:async args=>{call=args;return 'signed-hash';},
    client:{close:async()=>{}}
  };
  const c=await connectVideoCatalogue({
    port:'65001', token:Buffer.from(Array.from({length:32},(_,i)=>i)).toString('base64'),
    connect:async arg=>{passed=arg;return fake;}
  });
  assert.equal(passed.url.hostname,'127.0.0.1');
  assert.deepEqual(passed.token,Array.from({length:32},(_,i)=>i));
  assert.equal(c.appId,'video_catalogue');
  const result=await catalogueZomeCall(c,'submit_video_proposal',{title:'Test'});
  assert.equal(result,'signed-hash');
  assert.equal(call.zome_name,'video_catalogue');
  assert.deepEqual(call.provenance,agent);
  assert.equal(call.fn_name,'submit_video_proposal');
  assert.throws(()=>catalogueZomeCall(c,'admin_delete_everything',null),/Unsupported/);
});
test('missing role closes connection and missing token is refused', async () => {
  let closed=false;
  await assert.rejects(()=>connectVideoCatalogue({
    port:'65001',token:Array.from({length:32},(_,i)=>i),
    connect:async()=>({appInfo:async()=>({installed_app_id:'video_catalogue',cell_info:{}}),client:{close:async()=>{closed=true;}}})
  }),/role/);
  assert.equal(closed,true);
  await assert.rejects(()=>connectVideoCatalogue({port:'65001',token:'x',connect:async()=>{throw Error('never');}}),/token/);
});

import { classifyConnectError, connectVideoCatalogue as _connect } from '../src/core/catalogue-connection.js';
test('conductor token rejection and unreachable conductor are distinct, non-leaking errors',async()=>{
  const rejected=classifyConnectError(new Error('could not connect to ws://127.0.0.1:65001/ due to an invalid app authentication token - close code 1005'));
  assert.match(rejected.message,/expired, already used, or rejected/);
  assert.doesNotMatch(rejected.message,/65001|1005/);
  assert.match(classifyConnectError(new Error('ECONNREFUSED')).message,/Unable to reach local Holochain App API/);
  await assert.rejects(_connect({port:65001,token:Array.from({length:64},(_,i)=>i),
    connect:async()=>{throw new Error('invalid app authentication token');}}),/rejected/);
});
