import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalConductorPort, selectVideoCatalogueCell,
  connectVideoCatalogue, catalogueZomeCall } from '../src/core/catalogue-connection.js';
import { CellType, fakeAgentPubKey, fakeDnaHash } from '@holochain/client';

const agent = await fakeAgentPubKey(12);
const dnaHash=await fakeDnaHash(23);
const info = {
  installed_app_id:'video_catalogue',
  agent_pub_key:agent,
  cell_info:{ video_catalogue:[
    {type: CellType.Provisioned, value:{cell_id:[dnaHash, agent]}}
  ]}
};
test('rejects remote app addresses, invalid ports, wrong hApp role', () => {
  assert.equal(parseLocalConductorPort('65001'),65001);
  assert.throws(()=>parseLocalConductorPort('example.com:65001'),/port/);
  assert.throws(()=>parseLocalConductorPort('22'),/port/);
  assert.throws(()=>selectVideoCatalogueCell({cell_info:{}}),/role/);
  assert.deepEqual(selectVideoCatalogueCell(info).agent,agent);
  const tagged={cell_info:{video_catalogue:[{provisioned:{cell_id:[dnaHash,agent]}}]}};
  assert.deepEqual(selectVideoCatalogueCell(tagged).agent,agent);
});
test('connects using app authentication token and uses agent identity from conductor, not UI input', async () => {
  let passed, call;
  const fake = {
    appInfo:async()=>info,
    callZome:async args=>{call=args;return 'signed-hash';},
    client:{close:async()=>{}}
  };
  const c=await connectVideoCatalogue({
    port:'65001', token:'very-secret-app-token',
    connect:async arg=>{passed=arg;return fake;}
  });
  assert.equal(passed.url.hostname,'127.0.0.1');
  assert.equal(passed.token,'very-secret-app-token');
  assert.equal(c.appId,'video_catalogue');
  const result=await catalogueZomeCall(c,'submit_video_proposal',{title:'Test'});
  assert.equal(result,'signed-hash');
  assert.equal(call.zome_name,'video_catalogue');
  assert.deepEqual(call.provenance,agent);
  assert.equal(call.fn_name,'submit_video_proposal');
  assert.throws(()=>catalogueZomeCall(c,'admin_delete_everything',null),/Unsupported/);
  await catalogueZomeCall(c,'my_reviewer_authority',null);
  assert.equal(call.fn_name,'my_reviewer_authority');
  await catalogueZomeCall(c,'submit_rights_review',{proposal_hash:'test',finding:'needs_information'});
  assert.equal(call.fn_name,'submit_rights_review');
});
test('missing role closes connection and missing token is refused', async () => {
  let closed=false;
  await assert.rejects(()=>connectVideoCatalogue({
    port:'65001',token:'secret-token',
    connect:async()=>({appInfo:async()=>({cell_info:{}}),client:{close:async()=>{closed=true;}}})
  }),/role/);
  assert.equal(closed,true);
  await assert.rejects(()=>connectVideoCatalogue({port:'65001',token:'x',connect:async()=>{throw Error('never');}}),/token/);
});
