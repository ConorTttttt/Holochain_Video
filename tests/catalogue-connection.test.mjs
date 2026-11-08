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
    callZome:async args=>{call=args;return args.fn_name==='my_agent_key'?agent:'signed-hash';},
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
  assert.match(classifyConnectError(new Error('ECONNREFUSED')).message,/Unable to open the local Holochain App API/);
  await assert.rejects(_connect({port:65001,token:Array.from({length:64},(_,i)=>i),
    connect:async()=>{throw new Error('invalid app authentication token');}}),/rejected/);
});

import { classifyCatalogueError, wsClientOptionsForRuntime, scrubConductorText } from '../src/core/catalogue-connection.js';
import { HolochainError } from '@holochain/client';

test('browser runtime never passes Node ws options as WebSocket subprotocols', async () => {
  assert.equal(wsClientOptionsForRuntime(true), undefined);
  assert.deepEqual(wsClientOptionsForRuntime(false), { origin: 'http://127.0.0.1:5173' });
  let passed;
  await _connect({ port: 65001, token: Array.from({length:32},(_,i)=>i), wsClientOptions: null, verifySigning: false,
    connect: async arg => { passed = arg; return { appInfo: async () => info, client: { close: async () => {} } }; } });
  assert.equal('wsClientOptions' in passed, false);
});

test('connect verifies a signed my_agent_key call matches the authenticated agent', async () => {
  const other = await fakeAgentPubKey(99);
  let closed = false;
  await assert.rejects(_connect({ port: 65001, token: Array.from({length:32},(_,i)=>i),
    connect: async () => ({ appInfo: async () => info, callZome: async () => other, client: { close: async () => { closed = true; } } }) }),
    e => e.code === 'wrong_cell');
  assert.equal(closed, true);
  await assert.rejects(_connect({ port: 65001, token: Array.from({length:32},(_,i)=>i),
    connect: async () => ({ appInfo: async () => info, client: { close: async () => {} },
      callZome: async () => { throw new HolochainError('NoSigningCredentialsForCell', 'no signing credentials have been authorized'); } }) }),
    e => e.code === 'signing_missing');
});

test('every catalogue failure class has a distinct code and leaks no secret', () => {
  const capHex = 'ab'.repeat(64);
  const cases = [
    [new HolochainError('InvalidTokenError', 'could not connect due to an invalid app authentication token - close code 1005'), 'token_rejected'],
    [new HolochainError('ConnectionError', 'could not connect to Holochain Conductor API at ws://127.0.0.1:65001/ - undefined'), 'unavailable'],
    [new HolochainError('ConnectionError', 'could not connect - Error: Unexpected server response: 400'), 'origin_rejected'],
    [Object.assign(new Error('Aborted(CompileError: WebAssembly.instantiate(): violates the following Content Security Policy directive)'), { name: 'RuntimeError' }), 'wasm_blocked'],
    [Object.assign(new Error("Failed to construct 'WebSocket': The subprotocol '[object Object]' is invalid."), { name: 'SyntaxError' }), 'ws_client_invalid'],
    [Object.assign(new Error('Refused to connect because it violates connect-src'), { name: 'SecurityError' }), 'ws_csp_blocked'],
    [new HolochainError('NoSigningCredentialsForCell', 'no signing credentials have been authorized for cell'), 'signing_missing'],
    [new HolochainError('zome_call_unauthorized', 'Call was not authorized with reason BadCapGrant, cap secret Some(' + capHex + ')'), 'grant_rejected'],
    [new HolochainError('AppNotFound', 'App info not found.'), 'app_not_found'],
    [new HolochainError('WebsocketClosedError', 'Websocket is not open'), 'connection_closed'],
    [new HolochainError('ClientClosedWithPendingRequests', 'client closed with pending requests - close event code: 1006'), 'connection_closed'],
    [new HolochainError('ribosome_error', 'Wasm runtime error: Guest("rights_verified must be false ' + capHex + '")'), 'zome_rejected'],
    [new Error('Request timed out in 30000 ms: call_zome'), 'timeout']
  ];
  const seen = new Set();
  for (const [err, code] of cases) {
    const out = classifyCatalogueError(err);
    assert.equal(out.code, code, err.message);
    assert.doesNotMatch(out.message, new RegExp(capHex));
    seen.add(out.code);
  }
  assert.equal(seen.size, 12);
  assert.match(classifyCatalogueError(cases[11][0]).message, /rights_verified must be false/);
  assert.equal(scrubConductorText('key [' + Array(32).fill(7).join(',') + '] end'), 'key [redacted] end');
});
