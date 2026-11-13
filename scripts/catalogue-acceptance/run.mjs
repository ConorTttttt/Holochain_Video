// Invoked ONLY inside the filesystem/network/PID sandbox by the opt-in runner.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, cpSync, realpathSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createConnection, createServer } from 'node:net';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { AdminWebsocket, AppWebsocket, CellType, encodeHashToBase64 as b64,
  getSigningCredentials, setSigningCredentials } from '@holochain/client';
import { authorizeRevocableSigningCredentials, findSignerGrants, assertRevocableSignerGrants,
  revokeSignerGrants, isCapabilityDenial } from '../catalogue-signing-grant.mjs';
import { syntheticCatalogueProposal } from '../catalogue-test-fixtures.mjs';
import { catalogueGrantScope } from '../catalogue-grant-scope.mjs';
import { assertOfflineCatalogueTestNetwork, assertIsolatedCatalogueTestNamespace } from '../catalogue-test-network.mjs';
import { scrubConductorText } from '../../src/core/catalogue-connection.js';
import { rotate } from '../rotate-catalogue-grant.mjs';
import { parseCatalogueAuthFile } from '../../src/core/catalogue-auth.js';
import { SPRINT6_REVISION } from './isolation.mjs';
const root=process.cwd(), ORIGIN='http://127.0.0.1:5173';
const outer=JSON.parse(readFileSync(process.env.LOCAL_CI_REPORT,'utf8'));
const report={schema:'holochain-video.authority-acceptance.v1',commit:outer.commit,dirty:outer.dirty,
  sourceSha256:outer.sourceSha256,startedAt:new Date().toISOString(),status:'FAIL',
  isolation:outer.isolation,versions:{...outer.versions},agents:[],dna:{},cases:[],skipped:[],
  scope:'Genuine signed App API calls; test-only coordinator bypasses conveniences and invokes unchanged compiled production integrity callbacks. Peer reads use separate conductors after explicit peer-info exchange.'};
const output=join(root,'test-results/authority');mkdirSync(output,{recursive:true});
const temp=join(process.env.TMPDIR,'authority-owned');mkdirSync(temp,{mode:0o700});
const processes=[],admins=[],sockets=[],conductors=[];let stage='isolation';
const save=()=>writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
const exec=(cmd,args,options={})=>{
  const r=spawnSync(cmd,args,{cwd:root,env:process.env,encoding:'utf8',timeout:600000,maxBuffer:16*1024*1024,...options});
  if(r.status!==0){
    if(cmd==='cargo') console.log(r.stderr.split('\n').slice(-28).map(line=>scrubConductorText(line).replaceAll(root,'<source>')).join('\n'));
    throw Error('tool_failed:'+cmd);
  }
  return r.stdout;
};
const wasmflags='--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined --remap-path-prefix='+resolve(root,'..')+'=/build';
const hashFile=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
async function check(id,layer,fn){
  stage=id;
  try{await fn();report.cases.push({id,layer,status:'PASS'});console.log('PASS '+id);}
  catch(error){report.cases.push({id,layer,status:'FAIL',reason:'assertion_or_operation_failed',diagnostic:scrubConductorText(error.message).replaceAll(root,'<source>').replaceAll(temp,'<temporary>')});throw Error('case_failed:'+id);}
  finally{save();}
}
async function reject(id,layer,fn,pattern){
  await check(id,layer,async()=>{
    let failure;
    try{await fn();}catch(e){failure=e;}
    assert.ok(failure,'operation must be rejected');
    const message=String(failure.message??failure);
    assert.match(message,pattern,'must reject for the intended reason, not timeout/transport');
    assert.doesNotMatch(message,/ECONNREFUSED|timed out|WebsocketClosed/);
  });
}
// A capability refusal counts only as the conductor's ZomeCallUnauthorized
// BadCapGrant response; any other error (timeout, transport, malformed,
// BadNonce, zome/integrity failure) fails the case.
async function denied(fn){
  let failure;
  try{await fn();}catch(e){failure=e;}
  assert.ok(failure,'call must be refused by the conductor');
  assert.ok(isCapabilityDenial(failure),'expected exact BadCapGrant capability denial, got '+String(failure?.name)+': '+String(failure?.message));
}
async function deny(id,layer,fn){await check(id,layer,()=>denied(fn));}
const probeFunctions={type:'listed',value:['raw_proposal','raw_review','raw_review_link','raw_update_review','raw_delete_entry','raw_record'].map(n=>['authority_probe',n])};
const normalScope=scope=>{assert.equal(scope.type,'listed');return scope.value.map(p=>p.join('::')).sort();};
async function provision(admin,appId,agent,happ,reviewer){
  verifyNamespace();
  const info=await admin.installApp({installed_app_id:appId,agent_key:agent,source:{type:'path',value:happ}});
  await admin.enableApp({installed_app_id:appId});
  const cell=info.cell_info.video_catalogue.find(x=>x.type===CellType.Provisioned).value.cell_id;
  // Revocable credential: one single-function grant per permitted function.
  const {credentials}=await authorizeRevocableSigningCredentials(admin,cell,catalogueGrantScope(reviewer));
  const productionGrants=signerGrants(await admin.listCapabilityGrants({installed_app_id:appId,include_revoked:true}),cell,credentials,catalogueGrantScope(reviewer));
  const {credentials:probe}=await authorizeRevocableSigningCredentials(admin,cell,probeFunctions);
  signerGrants(await admin.listCapabilityGrants({installed_app_id:appId,include_revoked:true}),cell,probe,probeFunctions);
  const token=(await admin.issueAppAuthenticationToken({installed_app_id:appId,expiry_seconds:1200,single_use:false})).token;
  const ports=await admin.listAppInterfaces();
  const app=await AppWebsocket.connect({url:new URL('ws://127.0.0.1:'+ports[0].port),token,wsClientOptions:{origin:ORIGIN}});
  sockets.push(app);
  return {admin,appId,agent,cell,app,credentials,probe,productionGrants};
}
function signerGrants(listing,cell,credentials,scope){
  const {active,revoked}=findSignerGrants(listing,cell,credentials.signingKey);
  assert.equal(revoked.length,0);
  assert.deepEqual(assertRevocableSignerGrants(active,scope),normalScope(scope));
  return active;
}
const listingFor=u=>u.admin.listCapabilityGrants({installed_app_id:u.appId,include_revoked:true});
async function appConnection(u){
  verifyNamespace();
  const token=(await u.admin.issueAppAuthenticationToken({installed_app_id:u.appId,expiry_seconds:1200,single_use:false})).token;
  const ports=await u.admin.listAppInterfaces();assert.equal(ports.length,1);
  const app=await AppWebsocket.connect({url:new URL('ws://127.0.0.1:'+ports[0].port),token,wsClientOptions:{origin:ORIGIN}});
  sockets.push(app);return app;
}
// Every revoked single-function grant must be refused, not only my_agent_key.
// A refusal happens before the payload reaches the zome, so null is safe.
async function allDenied(u,app,credentials,scope){
  for(const [zome_name,fn_name] of scope.value){
    verifyNamespace();setSigningCredentials(u.cell,credentials);
    await denied(()=>app.callZome({cell_id:u.cell,zome_name,fn_name,provenance:u.agent,payload:null},20000));
  }
  return scope.value.length;
}
// The conductor-authored Delete for each revoked grant must name that grant's
// own entry hash; DhtStore::valid_cap_grants excludes grants by entry hash.
async function revocationDeletes(u,grantHashes){
  const records=(await u.admin.dumpFullState({cell_id:u.cell})).source_chain_dump.records;
  return grantHashes.map(hash=>{
    const create=records.find(r=>sameHash(r.action_address,hash));
    const deletes=records.filter(r=>deleteData(r)&&sameHash(deleteData(r).deletes_address,hash));
    const createEntry=create?.action?.data?.entry_hash;
    return {created:!!create,deletes:deletes.length,
      matches:deletes.length===1&&createEntry!=null&&sameHash(deleteData(deletes[0]).deletes_entry_address,createEntry)};
  });
}
// State dumps are JSON: hashes arrive as {type:'Buffer',data:[...]}.
const deleteData=r=>r?.action?.data?.type==='Delete'?r.action.data:null;
const hashText=h=>h instanceof Uint8Array?b64(h):Array.isArray(h?.data)?b64(Uint8Array.from(h.data)):null;
const sameHash=(a,b)=>{const x=hashText(a);return x!=null&&x===hashText(b);};
function call(u,fn,payload=null,probe=false,credentials=probe?u.probe:u.credentials){
  verifyNamespace();
  setSigningCredentials(u.cell,credentials);
  return u.app.callZome({cell_id:u.cell,zome_name:probe?'authority_probe':'video_catalogue',fn_name:fn,provenance:u.agent,payload},20000);
}
async function peers(){
  const records=(await Promise.all(admins.map(a=>a.agentInfo({dna_hashes:null})))).flat();
  for(const admin of admins)await admin.addAgentInfo({agent_infos:records});
}
async function eventually(fn,accept){
  const deadline=Date.now()+60000;let attempts=0;
  while(Date.now()<deadline){
    attempts++;await peers();
    const result=await fn();
    report.consistency={stage,attempts,lastResultCount:Array.isArray(result)?result.length:result?1:0};save();
    if(accept(result))return result;
    await pause(500);
  }
  throw Error('cross_conductor_consistency_timeout');
}
async function retryDependencyWrite(id,fn){
  const started=Date.now();let attempts=0;
  while(true){
    attempts++;
    try{const value=await fn();(report.dependencyWriteRetries??={})[id]=attempts-1;return value;}
    catch(error){
      if(!/commit could not be completed but may be retried: DepMissingFromDht/.test(String(error.message))||Date.now()-started>=30000)throw error;
      await peers();await pause(500);
    }
  }
}
const proposalInput=syntheticCatalogueProposal;
const proposalEntry=(u,extra={})=>({...proposalInput('raw'),schema:'holochain-video.catalogue-proposal.v1',publisher:b64(u.agent),status:'awaiting_review',rights_verified:false,publicly_playable:false,...extra});
const reviewEntry=(u,hash,extra={})=>({schema:'holochain-video.rights-review.v1',proposal_hash:hash,reviewer:b64(u.agent),finding:'evidence_checked',reason_code:'original_evidence',status:'recorded',grants_playback:false,grants_export:false,...extra});
const reviewInput=hash=>({proposal_hash:hash,finding:'evidence_checked',reason_code:'original_evidence'});
function pack(name,wasms,reviewers,probe=false){
  const dir=join(temp,'bundles',name);mkdirSync(dir,{recursive:true});
  const prop=reviewers===null?'~':JSON.stringify({reviewer_agents:reviewers});
  writeFileSync(join(dir,'dna.yaml'),`manifest_version: "0"\nname: video_catalogue\nintegrity:\n  network_seed: ~\n  properties: ${prop}\n  zomes:\n    - name: video_catalogue_integrity\n      path: ${JSON.stringify(wasms.integrity)}\ncoordinator:\n  zomes:\n    - name: video_catalogue\n      path: ${JSON.stringify(wasms.coordinator)}\n      dependencies:\n        - name: video_catalogue_integrity\n${probe?`    - name: authority_probe\n      path: ${JSON.stringify(wasms.probe)}\n      dependencies:\n        - name: video_catalogue_integrity\n`:''}`);
  exec('hc',['dna','pack',dir]);
  const dna=join(dir,'video_catalogue.dna');
  const hash=exec('hc',['dna','hash',dna]).match(/uhC0k[A-Za-z0-9_-]+/)?.[0];assert.ok(hash);
  writeFileSync(join(dir,'happ.yaml'),`manifest_version: "0"\nname: video_catalogue\nroles:\n  - name: video_catalogue\n    provisioning:\n      strategy: create\n      deferred: false\n    dna:\n      path: ./video_catalogue.dna\n      modifiers:\n        network_seed: ~\n        properties: ~\n      installed_hash: ~\n      clone_limit: 0\n`);
  exec('hc',['app','pack',dir]);
  return {hash,happ:join(dir,'video_catalogue.happ')};
}
function build(manifest,label){
  console.log('BUILD '+label);
  exec('cargo',['build','--locked','--offline','--manifest-path',manifest,'--release','--target','wasm32-unknown-unknown'],{env:{...process.env,RUSTFLAGS:wasmflags}});
  const dest=join(temp,'wasm',label);mkdirSync(dest,{recursive:true});
  const out={};for(const [key,name] of [['integrity','video_catalogue_integrity'],['coordinator','video_catalogue'],['probe','catalogue_authority_probe']]){
    const from=join(process.env.CARGO_TARGET_DIR,'wasm32-unknown-unknown/release',name+'.wasm');
    if(existsSync(from)){out[key]=join(dest,name+'.wasm');cpSync(from,out[key]);}
  }
  return out;
}
const verifyNamespace=assertIsolatedCatalogueTestNamespace;
async function startLocalRelay(){
  verifyNamespace();
  await new Promise((ok,fail)=>{const server=createServer();server.once('error',e=>fail(Error('namespace_port9_bind_'+e.code)));server.listen(9,'127.0.0.1',()=>server.close(ok));});
  report.versions.bootstrapRelay=exec('kitsune2-bootstrap-srv',['--version']).trim();
  const child=spawn('kitsune2-bootstrap-srv',['--listen','127.0.0.1:9','--quic-bind-addr','127.0.0.1:7842'],
    {cwd:temp,env:{...process.env,RUST_LOG:'info'},stdio:['ignore','pipe','pipe']});
  processes.push(child);let relayLog='';for(const stream of [child.stdout,child.stderr])stream.on('data',d=>{relayLog=(relayLog+d).slice(0,4000);});
  for(let i=0;i<80;i++){
    if(child.exitCode!==null)throw Error('disposable_loopback_relay_exited');
    try{await new Promise((ok,fail)=>{const socket=createConnection({host:'127.0.0.1',port:9});socket.setTimeout(300,()=>{socket.destroy();fail(Error('relay_wait'));});socket.once('connect',()=>{socket.destroy();ok();});socket.once('error',fail);});report.localRelay={endpoint:'http://127.0.0.1:9/',quic:'127.0.0.1:7842',ownedProcess:true};save();console.log('READY namespace-local-bootstrap-relay');return;}catch{await pause(100);}
  }
  throw Error('disposable_loopback_relay_not_ready:'+scrubConductorText(relayLog));
}
async function startConductor(index){
  verifyNamespace();
  const dir=join(temp,'conductor-'+index);mkdirSync(dir);
  exec('hc',['sandbox','--piped','create','--in-process-lair','--root',dir,'--directories','cell','network','mem'],{cwd:dir,input:'synthetic-disposable-passphrase\n'});
  const directories=readFileSync(join(dir,'.hc'),'utf8').trim().split(/\r?\n/);
  assert.equal(directories.length,1);assert.equal(realpathSync(directories[0]),join(dir,'cell'));
  const config=join(directories[0],'conductor-config.yaml');
  let yaml=readFileSync(config,'utf8');
  for(const key of ['bootstrap_url','relay_url']){
    const pattern=new RegExp('^(\\s{2,}'+key+':\\s*).*$', 'gm');assert.equal([...yaml.matchAll(pattern)].length,1);
    yaml=yaml.replace(pattern,(_,prefix)=>prefix+"'http://127.0.0.1:9/'");
  }
  const adminPort=65200+index*10,appPort=adminPort+1;
  yaml=yaml.replace(/^(\s+port:)\s*\d+\s*$/m,'$1 '+adminPort);
  yaml=yaml.replace(/allowed_origins:.*$/gm,'allowed_origins: '+JSON.stringify(ORIGIN));
  // Owner-approved exception: only this exact scalar flag; endpoints unchanged.
  yaml=yaml.replace(/^  advanced:[ \t]*(?:~|null)[ \t]*$/m,'  advanced: {irohTransport: {relayAllowPlainText: true}}');
  assertOfflineCatalogueTestNetwork(yaml);writeFileSync(config,yaml,{mode:0o600});
  conductors[index]={dir,config,adminPort,appPort};
  return launchConductor(index,true);
}
// Restart the SAME disposable conductor (same config, Lair and databases).
async function restartConductor(index){
  verifyNamespace();
  const state=conductors[index];
  await Promise.race([admins[index].client.close(),pause(1500)]).catch(()=>{});
  const exited=ms=>Promise.race([new Promise(r=>state.child.exitCode!==null||state.child.signalCode!==null?r():state.child.once('exit',r)),pause(ms)]);
  const stopped=()=>state.child.exitCode!==null||state.child.signalCode!==null;
  state.child.kill('SIGTERM');await exited(20000);
  // Committed source-chain state must survive either a graceful or hard stop.
  (report.conductorStops??=[]).push({index,graceful:stopped()});
  if(!stopped()){state.child.kill('SIGKILL');await exited(10000);}
  assert.ok(stopped(),'disposable conductor must stop before restart');
  return launchConductor(index,false);
}
async function launchConductor(index,fresh){
  const {dir,config,adminPort,appPort}=conductors[index];
  const child=spawn('holochain',['--piped','--config-path',config],{cwd:dir,env:{...process.env,RUST_LOG:'error'},stdio:['pipe','pipe','pipe']});
  conductors[index].child=child;
  processes.push(child);child.stdin.end('synthetic-disposable-passphrase\n');
  // Never persist raw conductor diagnostics: rejected calls can contain secrets.
  let startup='';
  for(const stream of [child.stdout,child.stderr]) stream.on('data',chunk=>{startup=(startup+chunk).slice(0,12000);});
  let admin;
  for(let i=0;i<80;i++){
    if(child.exitCode!==null){const lines=startup.split('\n');const at=lines.findIndex(l=>/panicked at|ERROR|^Error|error:/i.test(l));
      throw Error('disposable_conductor_exited:'+lines.slice(Math.max(0,at),Math.max(0,at)+4).map(l=>l.replaceAll(temp,'<temporary>').replace(/[0-9a-fA-F]{32,}/g,'[redacted]').replace(/[A-Za-z0-9+/_-]{40,}={0,2}/g,'[redacted]').slice(0,2000)).join(' '));}
    try{admin=await AdminWebsocket.connect({url:new URL('ws://127.0.0.1:'+adminPort),wsClientOptions:{origin:ORIGIN}});break;}catch{await pause(200);}
  }
  assert.ok(admin,'fresh conductor must start');
  assert.ok(child.pid>1); // Child was created by this sandbox-owned worker.
  if(!fresh){
    // Restarted conductor keeps its installed apps and App interface.
    assert.ok((await admin.listAppInterfaces()).some(i=>i.port===appPort));
    admins[index]=admin;report.conductorRestarts=(report.conductorRestarts||0)+1;save();console.log('READY restarted-conductor-'+index);return admin;
  }
  assert.deepEqual(await admin.listApps({}),[]);assert.deepEqual(await admin.listAppInterfaces(),[]);
  await admin.attachAppInterface({port:appPort,allowed_origins:ORIGIN});admins.push(admin);
  report.conductors=(report.conductors||0)+1;save();console.log('READY isolated-conductor-'+index);return admin;
}
// Observation only (not a pass/fail case): production integrity rejects every
// Delete op, including an agent's own capability-grant revocation. Holochain
// 0.7.0 issues warrants for app-validation rejections by default.
async function observeWarrants(){
  const deadline=Date.now()+45000;let observation;
  // Dumps are JSON; a hash appears as {"type":"Buffer","data":[...]}.
  const needle=bytes=>'"data":['+Array.from(bytes instanceof Uint8Array?bytes:bytes.data).join(',')+']';
  const names=['Alice','Bob','Charlie'];
  // Every committed Delete in these chains is an admin capability revocation;
  // integrity rejects all app-level deletes before they are committed.
  const capabilityDeletes=[];
  for(const [i,u] of users.entries()){
    const records=(await u.admin.dumpFullState({cell_id:u.cell})).source_chain_dump.records;
    for(const r of records)if(deleteData(r))capabilityDeletes.push({author:names[i],needle:needle(r.action_address)});
  }
  while(true){
    await peers();
    observation={};
    for(const [name,u] of [['Alice',users[0]],['Charlie',users[2]]]){
      // Without a limit, 0.7.0 returns every DHT op of the DNA in one dump.
      const dump=await u.admin.dumpFullState({cell_id:u.cell});
      const all=['validation_limbo','integration_limbo','integrated'].flatMap(k=>dump.integration_dump[k]);
      const warrants=all.map(op=>JSON.stringify(op)).filter(text=>/warrant/i.test(text));
      observation[name]={opsScanned:all.length,warrantOps:warrants.length,warrants:warrants.map(text=>({
        referencesAgents:names.filter((_,i)=>text.includes(needle(users[i].agent))),
        referencesCapabilityRevocationDeleteBy:[...new Set(capabilityDeletes.filter(d=>text.includes(d.needle)).map(d=>d.author))]}))};
    }
    if(Object.values(observation).some(o=>o.warrantOps>0)||Date.now()>deadline)break;
    await pause(1000);
  }
  return {heldBy:observation,capabilityRevocationDeletes:capabilityDeletes.length,waitedUpToMs:45000,gating:false};
}
let users=[],bob0;
try{
  assert.equal(process.env.CI,'1');assert.ok(outer.isolation.filesystem==='minimal-mount-namespace-root-tools-and-temp-only');
  assert.equal(exec('ip',['route','show']).trim(),'');assert.equal(exec('ip',['-j','link','show']).includes('eth0'),false);
  // Minimal filesystem must not expose host account/private-data directories.
  assert.equal(existsSync('/home/sf/.local/share/holochain-video'),false);
  report.versions.holochain=exec('holochain',['--version']).trim();assert.match(report.versions.holochain,/^holochain 0\.7\.0$/);
  stage='start-local-relay';await startLocalRelay();
  stage='start-conductors';for(let i=0;i<3;i++)await startConductor(i);
  stage='build-production';const production=build('dna/video_catalogue/Cargo.toml','production');
  stage='build-probe';const probe=build('tests/authority-probe/Cargo.toml','probe');production.probe=probe.probe;
  stage='build-original-sprint6';const original=build('acceptance-sprint6/Cargo.toml','sprint6');
  const old=pack('sprint6',original,null),empty=pack('empty',production,[]),emptyProbe=pack('empty-probe',production,[],true);
  assert.equal(empty.hash,emptyProbe.hash,'test coordinator must not change integrity DNA identity');
  report.dna={sprint6Revision:SPRINT6_REVISION,sprint6:old.hash,empty:empty.hash,productionIntegrityWasmSha256:hashFile(production.integrity),probePreservesProductionDnaHash:true};save();
  const agents=await Promise.all(admins.map(a=>a.generateAgentPubKey()));report.agents=agents.map((key,i)=>({name:['Alice','Bob','Charlie'][i],publicKey:b64(key)}));
  assert.equal(new Set(agents.map(b64)).size,3);
  stage='provision-empty-governance';const configA=[];for(let i=0;i<3;i++)configA.push(await provision(admins[i],'empty',agents[i],emptyProbe.happ,true));
  const [alice0,,charlie0]=configA;bob0=configA[1];
  stage='empty-governance-peer-discovery';const emptyHash=await call(alice0,'submit_video_proposal',proposalInput('empty'));
  await eventually(()=>call(bob0,'get_video_proposal',emptyHash),v=>!!v);
  for(const u of configA){
    const name=report.agents.find(a=>a.publicKey===b64(u.agent)).name;
    await check('empty-'+name+'-no-authority','coordinator',async()=>assert.equal(await call(u,'my_reviewer_authority'),false));
    await reject('empty-'+name+'-review-denied','coordinator',()=>call(u,'submit_rights_review',{...reviewInput(emptyHash),reviewer_agents:[b64(u.agent)],reviewer:b64(u.agent)}),/Not an authorised reviewer/);
    await reject('empty-'+name+'-raw-review-denied','integrity',()=>call(u,'raw_review',reviewEntry(u,emptyHash),true),/author not in DNA reviewer allowlist/);
  }
  const configured=pack('bob-authorised',production,[b64(agents[1])]),configuredProbe=pack('bob-authorised-probe',production,[b64(agents[1])],true);
  assert.equal(configured.hash,configuredProbe.hash);assert.notEqual(old.hash,empty.hash);assert.notEqual(empty.hash,configured.hash);
  report.dna.configured=configured.hash;save();
  for(let i=0;i<3;i++)users.push(await provision(admins[i],'configured',agents[i],configuredProbe.happ,i===1));
  const [alice,bob,charlie]=users;
  await check('distinct-signed-publisher-identities','signing',async()=>{
    for(const u of users)assert.equal(b64(await call(u,'my_agent_key')),b64(u.agent));
  });
  let aliceHash,bobHash;
  await check('alice-and-bob-create-author-bound-proposals','coordinator',async()=>{
    aliceHash=await call(alice,'submit_video_proposal',proposalInput('Alice',{publisher:b64(bob.agent),status:'approved',rights_verified:true,publicly_playable:true}));
    bobHash=await call(bob,'submit_video_proposal',proposalInput('Bob',{publisher:b64(alice.agent),status:'approved',rights_verified:true,publicly_playable:true}));
    for(const [u,hash] of [[alice,aliceHash],[bob,bobHash]]){
      const record=await call(u,'raw_record',hash,true);assert.equal(b64(record.signed_action.hashed.content.header.author),b64(u.agent));assert.equal(record.signed_action.signature.length,64);
      const p=await call(u,'get_video_proposal',hash);assert.equal(p.proposal.publisher,b64(u.agent));assert.equal(p.proposal.status,'awaiting_review');assert.equal(p.proposal.rights_verified,false);assert.equal(p.proposal.publicly_playable,false);
    }
  });
  await eventually(()=>call(bob,'get_video_proposal',aliceHash),v=>!!v);
  await eventually(()=>call(charlie,'get_video_proposal',aliceHash),v=>!!v);
  await check('publisher-lists-own-records-only','coordinator',async()=>{
    for(const [u,hash] of [[alice,aliceHash],[bob,bobHash]]){const list=await call(u,'my_video_proposals');assert.equal(list.length,1);assert.equal(b64(list[0].action_hash),b64(hash));assert.equal(list[0].proposal.publisher,b64(u.agent));}
  });
  for(const [u,other,name] of [[alice,bob,'Alice'],[bob,alice,'Bob']]){
    await deny(name+'-signed-as-other-agent-denied','signing',()=>call(u,'my_agent_key',null,false,other.credentials));
    await reject(name+'-raw-publisher-forgery-denied','integrity',()=>call(u,'raw_proposal',proposalEntry(u,{publisher:b64(other.agent)}),true),/proposal publisher is not the signed action author/);
    for(const fields of [{status:'approved'},{rights_verified:true},{publicly_playable:true}])await reject(name+'-raw-approval-'+Object.keys(fields)[0]+'-denied','integrity',()=>call(u,'raw_proposal',proposalEntry(u,fields),true),/publication\/rights approval cannot be self-asserted/);
  }
  await reject('malformed-proposal-integrity-denied','integrity',()=>call(alice,'raw_proposal',proposalEntry(alice,{source_sha256:'not-a-checksum'}),true),/source SHA-256 must be lowercase hex/);
  await check('raw-valid-control-enters-real-integrity','integrity',()=>call(bob,'raw_proposal',proposalEntry(bob),true));
  await check('publisher-and-reviewer-grants-explicitly-listed','capability',async()=>{
    // Exact restricted scope, issued as one single-function grant per function
    // (one secret, one assignee) so that revocation is effective on 0.7.0.
    for(const [u,reviewer] of [[alice,false],[bob,true],[charlie,false]]){
      const active=signerGrants(await listingFor(u),u.cell,u.credentials,catalogueGrantScope(reviewer));
      assert.ok(active.every(g=>g.cap_grant.functions.value.length===1));
      signerGrants(await listingFor(u),u.cell,u.probe,probeFunctions);
      assert.notEqual(b64(u.probe.signingKey),b64(u.credentials.signingKey));
    }
    report.grantScopes={publisher:normalScope(catalogueGrantScope(false)),reviewer:normalScope(catalogueGrantScope(true)),
      grantsPerCredential:{publisher:alice.productionGrants.length,reviewer:bob.productionGrants.length},functionsPerGrant:1,testProbeSeparate:true};
  });
  await deny('publisher-default-grant-cannot-review','capability',()=>call(alice,'submit_rights_review',{...reviewInput(aliceHash),reviewer:b64(bob.agent)}));
  await deny('charlie-default-grant-cannot-review','capability',()=>call(charlie,'submit_rights_review',reviewInput(aliceHash)));
  const {credentials:charlieReview}=await authorizeRevocableSigningCredentials(admins[2],charlie.cell,catalogueGrantScope(true));
  await reject('signing-permission-does-not-create-reviewer-authority','coordinator',()=>call(charlie,'submit_rights_review',reviewInput(aliceHash),false,charlieReview),/Not an authorised reviewer/);
  await reject('charlie-raw-review-integrity-denied','integrity',()=>call(charlie,'raw_review',reviewEntry(charlie,aliceHash),true),/author not in DNA reviewer allowlist/);
  await reject('alice-raw-self-review-integrity-denied','integrity',()=>call(alice,'raw_review',reviewEntry(alice,aliceHash),true),/author not in DNA reviewer allowlist/);
  await reject('allowlisted-bob-self-review-coordinator-denied','coordinator',()=>call(bob,'submit_rights_review',reviewInput(bobHash)),/Cannot review own proposal/);
  await reject('allowlisted-bob-self-review-integrity-denied','integrity',()=>call(bob,'raw_review',reviewEntry(bob,bobHash),true),/publisher cannot review own proposal/);
  let first,second;
  await check('independent-bob-records-conflicting-findings','coordinator',async()=>{
    first=await retryDependencyWrite('first-finding',()=>call(bob,'submit_rights_review',reviewInput(aliceHash)));
    second=await retryDependencyWrite('conflicting-finding',()=>call(bob,'submit_rights_review',{...reviewInput(aliceHash),finding:'rejected',reason_code:'missing_rights'}));
    assert.notEqual(b64(first),b64(second));
  });
  await check('bob-retrieves-own-two-findings','coordinator',async()=>assert.equal((await call(bob,'get_rights_reviews',aliceHash)).length,2));
  stage='cross-conductor-review-consistency';
  const found=await eventually(()=>call(alice,'get_rights_reviews',aliceHash),v=>v.length===2);
  await check('independent-conductor-retrieves-attributed-findings','peer-read',async()=>{
    assert.deepEqual(found.map(x=>x.review.finding).sort(),['evidence_checked','rejected']);
    for(const r of found){assert.equal(r.review.reviewer,b64(bob.agent));assert.equal(b64(r.review.proposal_hash),b64(aliceHash));assert.equal(r.review.grants_playback,false);assert.equal(r.review.grants_export,false);}
    for(const hash of [first,second]){const record=await call(alice,'raw_record',hash,true);assert.equal(b64(record.signed_action.hashed.content.header.author),b64(bob.agent));assert.equal(record.signed_action.signature.length,64);}
    report.syntheticRecords={proposal:b64(aliceHash),reviews:[b64(first),b64(second)]};
  });
  for(const [name,fields,pattern] of [
    ['forged-reviewer',{reviewer:b64(charlie.agent)},/reviewer identity must equal signed author/],
    ['invalid-finding',{finding:'approved'},/invalid review finding/],
    ['invalid-reason',{reason_code:'private-contract'},/invalid non-sensitive review reason/],
    ['playback-grant',{grants_playback:true},/review decision cannot grant playback/],
    ['export-grant',{grants_export:true},/review decision cannot grant playback/],
    ['invalid-reference',{proposal_hash:first},/missing field|deserialize|Serialization|invalid.*proposal/i]
  ])await reject(name+'-integrity-denied','integrity',()=>call(bob,'raw_review',reviewEntry(bob,aliceHash,fields),true),pattern);
  await reject('mismatched-review-link-denied','integrity',()=>call(bob,'raw_review_link',{proposal:bobHash,review:first},true),/review link not matched to proposal and author/);
  await reject('unlisted-review-link-denied','integrity',()=>call(charlie,'raw_review_link',{proposal:aliceHash,review:first},true),/linking author not an authorised reviewer/);
  await reject('review-update-denied','integrity',()=>call(bob,'raw_update_review',{original:first,review:reviewEntry(bob,aliceHash)},true),/append-only/);
  await reject('review-delete-denied','integrity',()=>call(bob,'raw_delete_entry',first,true),/append-only/);
  await reject('proposal-delete-denied','integrity',()=>call(alice,'raw_delete_entry',aliceHash,true),/append-only/);
  await deny('reviewer-grant-cannot-call-test-coordinator','capability',()=>call(bob,'raw_review',reviewEntry(bob,aliceHash),true,bob.credentials));
  await deny('missing-grant-denied','capability',()=>call(bob,'my_agent_key',null,false,{...bob.credentials,capSecret:undefined}));
  await deny('invalid-grant-denied','capability',()=>call(bob,'my_agent_key',null,false,{...bob.credentials,capSecret:new Uint8Array(randomBytes(64))}));
  const revokedCredentials=bob.credentials,revokedGrants=bob.productionGrants,reviewerScope=catalogueGrantScope(true);
  stage='revoke-disposable-grant';
  await check('disposable-grant-revocation-acknowledged','capability',async()=>{
    await revokeSignerGrants(bob.admin,bob.cell,revokedGrants,()=>listingFor(bob));
    const {active,revoked}=findSignerGrants(await listingFor(bob),bob.cell,revokedCredentials.signingKey);
    assert.equal(active.length,0);assert.equal(revoked.length,reviewerScope.value.length);
  });
  // No grace period: 0.7.0 commits the Delete action and its DeletedRecord
  // index in the same source-chain transaction that acknowledges the call.
  await check('revoked-disposable-grant-denied','capability',async()=>{
    report.revocation={grantsRevoked:revokedGrants.length,functionsDeniedSameConnection:await allDenied(bob,bob.app,revokedCredentials,reviewerScope)};save();
  });
  await check('revocation-deletes-name-revoked-grant-entries','source-chain',async()=>{
    const deletes=await revocationDeletes(bob,revokedGrants.map(g=>g.action_hash));
    report.revocation.deleteActions={grants:deletes.length,createFound:deletes.filter(d=>d.created).length,
      singleDelete:deletes.filter(d=>d.deletes===1).length,entryAddressMatchesGrant:deletes.filter(d=>d.matches).length};save();
    assert.ok(deletes.length===reviewerScope.value.length&&deletes.every(d=>d.created&&d.deletes===1&&d.matches));
  });
  await check('revoked-credential-denied-on-new-app-connection','capability',async()=>{
    const fresh=await appConnection(bob);
    try{report.revocation.functionsDeniedNewConnection=await allDenied(bob,fresh,revokedCredentials,reviewerScope);save();}
    finally{await Promise.race([fresh.client.close(),pause(1500)]).catch(()=>{});}
  });
  await check('replacement-disposable-reviewer-grant-valid','capability',async()=>{
    const {credentials:fresh}=await authorizeRevocableSigningCredentials(bob.admin,bob.cell,reviewerScope);
    assert.notEqual(b64(fresh.signingKey),b64(revokedCredentials.signingKey));
    assert.notEqual(Buffer.from(fresh.capSecret).toString('hex'),Buffer.from(revokedCredentials.capSecret).toString('hex'));
    bob.productionGrants=signerGrants(await listingFor(bob),bob.cell,fresh,reviewerScope);
    bob.credentials=fresh;assert.equal(b64(await call(bob,'my_agent_key')),b64(bob.agent));
  });
  await deny('replacement-reviewer-grant-cannot-call-test-coordinator','capability',()=>call(bob,'raw_record',aliceHash,true,bob.credentials));
  await reject('rotated-reviewer-scope-still-denies-self-review','coordinator',()=>call(bob,'submit_rights_review',reviewInput(bobHash)),/Cannot review own proposal/);
  await check('findings-never-authorise-publication','peer-read',async()=>{
    const p=await call(alice,'get_video_proposal',aliceHash);assert.equal(p.proposal.publicly_playable,false);assert.equal(p.proposal.rights_verified,false);assert.equal(p.proposal.status,'awaiting_review');assert.equal((await call(alice,'get_rights_reviews',aliceHash)).length,2);
  });
  stage='restart-disposable-conductor';
  for(const u of [bob,bob0])await Promise.race([u.app.client.close(),pause(1500)]).catch(()=>{});
  await restartConductor(1);bob.admin=admins[1];bob0.admin=admins[1];
  // Cells start asynchronously after restart: wait until Bob's cell runs, so
  // a CellDisabled error can never be mistaken for (or mask) a denial.
  for(let i=0;!(await bob.admin.listCellIds()).some(id=>sameHash(id[0],bob.cell[0])&&sameHash(id[1],bob.cell[1]));i++){
    assert.ok(i<300,'restarted cell must start');await pause(200);
  }
  bob.app=await appConnection(bob);
  await check('revoked-credential-denied-after-conductor-restart','capability',async()=>{
    report.revocation.functionsDeniedAfterRestart=await allDenied(bob,bob.app,revokedCredentials,reviewerScope);
    const {active,revoked}=findSignerGrants(await listingFor(bob),bob.cell,revokedCredentials.signingKey);
    assert.equal(active.length,0);assert.equal(revoked.length,reviewerScope.value.length);save();
  });
  await check('replacement-credential-valid-after-conductor-restart','capability',async()=>{
    assert.equal(b64(await call(bob,'my_agent_key')),b64(bob.agent));
    signerGrants(await listingFor(bob),bob.cell,bob.credentials,reviewerScope);
  });
  await deny('replacement-scope-restricted-after-conductor-restart','capability',()=>call(bob,'raw_record',aliceHash,true,bob.credentials));
  await reject('self-review-denied-after-conductor-restart','coordinator',()=>call(bob,'submit_rights_review',reviewInput(bobHash)),/Cannot review own proposal/);
  // The operator rotation tool (issue #21) against a real disposable conductor:
  // a fourth synthetic agent installs the configured hApp as video_catalogue.
  stage='rotation-tool';
  const dana={admin:admins[0],appId:'video_catalogue'};
  dana.agent=await dana.admin.generateAgentPubKey();
  dana.cell=(await dana.admin.installApp({installed_app_id:dana.appId,agent_key:dana.agent,source:{type:'path',value:configured.happ}}))
    .cell_info.video_catalogue.find(x=>x.type===CellType.Provisioned).value.cell_id;
  await dana.admin.enableApp({installed_app_id:dana.appId});
  const rotationDir=join(temp,'rotation');mkdirSync(rotationDir,{mode:0o700});
  const enc=bytes=>Buffer.from(bytes).toString('base64');
  const authFile=async(name,credentials)=>{
    const token=(await dana.admin.issueAppAuthenticationToken({installed_app_id:dana.appId,expiry_seconds:1200,single_use:false})).token;
    const file=join(rotationDir,name);
    writeFileSync(file,JSON.stringify({schema:'holochain-video.local-app-auth.v1',appId:'video_catalogue',port:conductors[0].appPort,
      token:Array.from(token),cellId:dana.cell.map(b64),credentials:{capSecret:enc(credentials.capSecret),signingKey:enc(credentials.signingKey),
      keyPair:{publicKey:enc(credentials.keyPair.publicKey),privateKey:enc(credentials.keyPair.privateKey)}}}),{mode:0o600,flag:'wx'});
    return file;
  };
  const publisherScope=catalogueGrantScope(false);
  await check('rotation-tool-refuses-pre-fix-multi-function-credential','capability',async()=>{
    await dana.admin.authorizeSigningCredentials(dana.cell,publisherScope);const legacy=getSigningCredentials(dana.cell);
    const before=findSignerGrants(await listingFor(dana),dana.cell,legacy.signingKey);
    assert.equal(before.active.length,1);assert.equal(before.active[0].cap_grant.functions.value.length,6);
    const grantsBefore=(await listingFor(dana)).flatMap(([,g])=>g).length;
    const input=await authFile('legacy.json',legacy),output=join(rotationDir,'legacy-rotated.json');
    verifyNamespace();
    await assert.rejects(rotate({adminPort:conductors[0].adminPort,input,output,apply:true}),/Rotation audit: legacy_multi_function_grant_not_revocable/);
    assert.equal(existsSync(output),false);
    const after=await listingFor(dana);
    assert.equal(after.flatMap(([,g])=>g).length,grantsBefore,'refusal must not create or revoke any grant');
    assert.equal(findSignerGrants(after,dana.cell,legacy.signingKey).active.length,1);
  });
  await check('rotation-tool-rotates-revocable-credential','capability',async()=>{
    const {credentials:old}=await authorizeRevocableSigningCredentials(dana.admin,dana.cell,publisherScope);
    const oldGrants=signerGrants(await listingFor(dana),dana.cell,old,publisherScope);
    const input=await authFile('revocable.json',old),output=join(rotationDir,'revocable-rotated.json');
    verifyNamespace();
    const audit=await rotate({adminPort:conductors[0].adminPort,input,output});
    assert.equal(audit.rotated,false);assert.equal(audit.grants,6);assert.equal(existsSync(output),false);
    verifyNamespace();
    const result=await rotate({adminPort:conductors[0].adminPort,input,output,apply:true});
    assert.equal(result.rotated,true);
    const fresh=parseCatalogueAuthFile(JSON.parse(readFileSync(output,'utf8'))).credentials;
    assert.notEqual(b64(fresh.signingKey),b64(old.signingKey));
    const listing=await listingFor(dana);
    assert.equal(findSignerGrants(listing,dana.cell,old.signingKey).active.length,0);
    assert.equal(findSignerGrants(listing,dana.cell,old.signingKey).revoked.length,oldGrants.length);
    signerGrants(listing,dana.cell,fresh,publisherScope);
    dana.app=await appConnection(dana);
    report.rotationTool={oldFunctionsDeniedNewConnection:await allDenied(dana,dana.app,old,publisherScope)};
    verifyNamespace();setSigningCredentials(dana.cell,fresh);
    assert.equal(b64(await dana.app.callZome({cell_id:dana.cell,zome_name:'video_catalogue',fn_name:'my_agent_key',provenance:dana.agent,payload:null},20000)),b64(dana.agent));
    await denied(()=>dana.app.callZome({cell_id:dana.cell,zome_name:'video_catalogue',fn_name:'submit_rights_review',provenance:dana.agent,payload:null},20000));
    save();
  });
  // Capability-only comparison on the SAME real conductor, agent and DNA; only
  // the grant shape differs. A one-function grant (what a minimal reproduction
  // uses) is revoked; the pre-fix multi-function credential shape is not,
  // because 0.7.0 names a re-hashed entry in the Delete. The runtime refuses
  // exactly when the Delete names the grant's own entry hash.
  await check('holochain-070-revocation-depends-on-deleted-entry-hash','characterisation',async()=>{
    const results=[];
    for(const [shape,scope] of [['single-function',{type:'listed',value:[['video_catalogue','my_agent_key']]}],['pre-fix-multi-function',catalogueGrantScope(false)]]){
      let creds;
      if(shape==='single-function')creds=(await authorizeRevocableSigningCredentials(charlie.admin,charlie.cell,scope)).credentials;
      else{await charlie.admin.authorizeSigningCredentials(charlie.cell,scope);creds=getSigningCredentials(charlie.cell);}
      const {active}=findSignerGrants(await listingFor(charlie),charlie.cell,creds.signingKey);
      assert.equal(active.length,1);assert.equal(active[0].cap_grant.functions.value.length,scope.value.length);
      assert.equal(b64(await call(charlie,'my_agent_key',null,false,creds)),b64(charlie.agent));
      await charlie.admin.revokeZomeCallCapability({cell_id:charlie.cell,action_hash:active[0].action_hash});
      const listedRevoked=findSignerGrants(await listingFor(charlie),charlie.cell,creds.signingKey).revoked.length===1;
      const [del]=await revocationDeletes(charlie,[active[0].action_hash]);
      let runtime;
      try{await call(charlie,'my_agent_key',null,false,creds);runtime='authorized';}
      catch(error){runtime=isCapabilityDenial(error)?'denied':'other_error';}
      assert.ok(listedRevoked);assert.equal(del.created,true);assert.equal(del.deletes,1);assert.notEqual(runtime,'other_error');
      assert.equal(runtime==='denied',del.matches,'runtime refusal must coincide with the Delete naming the grant entry');
      results.push({shape,functions:scope.value.length,listedRevoked,deleteEntryAddressMatchesGrant:del.matches,runtime});
    }
    report.revocationCharacterisation=results;save();
    assert.equal(results[0].deleteEntryAddressMatchesGrant,true);assert.equal(results[0].runtime,'denied');
  });
  stage='observe-peer-validation-of-revocation';
  report.peerWarrantObservation=await observeWarrants();save();
  report.status='PASS';
}catch(error){report.error={stage,diagnostic:stage==='start-conductors'?error.message.replaceAll(temp,'<temporary>').slice(0,1200):scrubConductorText(error.message).replaceAll(root,'<source>').replaceAll(temp,'<temporary>'),code:String(error.message).startsWith('tool_failed:')?error.message:'acceptance_failed'};console.log('FAIL '+stage);process.exitCode=1;}
finally{
  for(const app of sockets)try{await Promise.race([app.client.close(),pause(1500)]);}catch{}
  for(const admin of admins)try{await Promise.race([admin.client.close(),pause(1500)]);}catch{}
  for(const child of processes){if(child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),pause(3000)]);if(child.exitCode===null)child.kill('SIGKILL');}}
  report.finishedAt=new Date().toISOString();report.cleanup={ownedConductorsStopped:processes.every(p=>p.exitCode!==null||p.killed),temporaryEnvironmentRemovedByParent:true};save();
  const lines=['# Real Holochain authority acceptance: '+report.status,'','Commit: '+report.commit+' · Dirty: '+report.dirty,
    'Started: '+report.startedAt+' · Finished: '+report.finishedAt,'','| Scenario | Enforcement layer | Result |','| --- | --- | --- |',
    ...report.cases.map(c=>'| '+c.id+' | '+c.layer+' | '+c.status+' |'),''];
  if(report.error) lines.push('Failure stage: '+report.error.stage+' ('+report.error.code+').');
  lines.push('','No unexecuted scenario is marked passing. Raw conductor errors, tokens, keys and capability secrets are excluded.');
  writeFileSync(join(output,'summary.md'),lines.join('\n')+'\n');
  console.log(`# tests ${report.cases.length}\n# pass ${report.cases.filter(c=>c.status==='PASS').length}\n# fail ${report.cases.filter(c=>c.status==='FAIL').length}\n# skipped 0\n# cancelled 0`);
}
