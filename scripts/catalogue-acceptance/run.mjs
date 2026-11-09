// Invoked ONLY inside the filesystem/network/PID sandbox by the opt-in runner.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, cpSync, realpathSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { AdminWebsocket, AppWebsocket, CellType, encodeHashToBase64 as b64,
  getSigningCredentials, setSigningCredentials } from '@holochain/client';
import { syntheticCatalogueProposal } from '../catalogue-test-fixtures.mjs';
import { catalogueGrantScope } from '../catalogue-grant-scope.mjs';
import { assertOfflineCatalogueTestNetwork } from '../catalogue-test-network.mjs';
import { findOldGrant } from '../rotate-catalogue-grant.mjs';
import { scrubConductorText } from '../../src/core/catalogue-connection.js';
import { SPRINT6_REVISION } from './isolation.mjs';
const root=process.cwd(), ORIGIN='http://127.0.0.1:5173';
const outer=JSON.parse(readFileSync(process.env.LOCAL_CI_REPORT,'utf8'));
const report={schema:'holochain-video.authority-acceptance.v1',commit:outer.commit,dirty:outer.dirty,
  sourceSha256:outer.sourceSha256,startedAt:new Date().toISOString(),status:'FAIL',
  isolation:outer.isolation,versions:{...outer.versions},agents:[],dna:{},cases:[],skipped:[],
  scope:'Genuine signed App API calls; test-only coordinator bypasses conveniences and invokes unchanged compiled production integrity callbacks. Peer reads use separate conductors after explicit peer-info exchange.'};
const output=join(root,'test-results/authority');mkdirSync(output,{recursive:true});
const temp=join(process.env.TMPDIR,'authority-owned');mkdirSync(temp,{mode:0o700});
const processes=[],admins=[],sockets=[];let stage='isolation';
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
const probeFunctions={type:'listed',value:['raw_proposal','raw_review','raw_review_link','raw_update_review','raw_delete_entry','raw_record'].map(n=>['authority_probe',n])};
const normalScope=scope=>{assert.equal(scope.type,'listed');return scope.value.map(p=>p.join('::')).sort();};
async function provision(admin,appId,agent,happ,reviewer){
  const info=await admin.installApp({installed_app_id:appId,agent_key:agent,source:{type:'path',value:happ}});
  await admin.enableApp({installed_app_id:appId});
  const cell=info.cell_info.video_catalogue.find(x=>x.type===CellType.Provisioned).value.cell_id;
  await admin.authorizeSigningCredentials(cell,catalogueGrantScope(reviewer));
  const credentials=getSigningCredentials(cell);
  const productionGrant=findOldGrant(await admin.listCapabilityGrants({installed_app_id:appId,include_revoked:true}),cell,credentials);
  assert.deepEqual(normalScope(productionGrant.cap_grant.functions),normalScope(catalogueGrantScope(reviewer)));
  await admin.authorizeSigningCredentials(cell,probeFunctions);
  const probe=getSigningCredentials(cell);
  const token=(await admin.issueAppAuthenticationToken({installed_app_id:appId,expiry_seconds:1200,single_use:false})).token;
  const ports=await admin.listAppInterfaces();
  const app=await AppWebsocket.connect({url:new URL('ws://127.0.0.1:'+ports[0].port),token,wsClientOptions:{origin:ORIGIN}});
  sockets.push(app);
  return {admin,appId,agent,cell,app,credentials,probe,productionGrant};
}
function call(u,fn,payload=null,probe=false,credentials=probe?u.probe:u.credentials){
  setSigningCredentials(u.cell,credentials);
  return u.app.callZome({cell_id:u.cell,zome_name:probe?'authority_probe':'video_catalogue',fn_name:fn,provenance:u.agent,payload},20000);
}
async function peers(){
  const records=(await Promise.all(admins.map(a=>a.agentInfo({dna_hashes:null})))).flat();
  for(const admin of admins)await admin.addAgentInfo({agent_infos:records});
}
async function eventually(fn,accept){
  for(let i=0;i<30;i++){
    await peers();
    const result=await fn();
    if(accept(result))return result;
    await pause(300);
  }
  throw Error('cross_conductor_consistency_timeout');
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
  exec('cargo',['build','--locked','--offline','--manifest-path',manifest,'--release','--target','wasm32-unknown-unknown'],{env:{...process.env,RUSTFLAGS:wasmflags}});
  const dest=join(temp,'wasm',label);mkdirSync(dest,{recursive:true});
  const out={};for(const [key,name] of [['integrity','video_catalogue_integrity'],['coordinator','video_catalogue'],['probe','catalogue_authority_probe']]){
    const from=join(process.env.CARGO_TARGET_DIR,'wasm32-unknown-unknown/release',name+'.wasm');
    if(existsSync(from)){out[key]=join(dest,name+'.wasm');cpSync(from,out[key]);}
  }
  return out;
}
async function startConductor(index){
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
  assertOfflineCatalogueTestNetwork(yaml);writeFileSync(config,yaml,{mode:0o600});
  const child=spawn('holochain',['--piped','--config-path',config],{cwd:dir,env:{...process.env,RUST_LOG:'error'},stdio:['pipe','pipe','pipe']});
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
  assert.deepEqual(await admin.listApps({}),[]);assert.deepEqual(await admin.listAppInterfaces(),[]);
  assert.ok(child.pid>1); // Child was created by this sandbox-owned worker.
  await admin.attachAppInterface({port:appPort,allowed_origins:ORIGIN});admins.push(admin);
  report.conductors=(report.conductors||0)+1;save();return admin;
}
try{
  assert.equal(process.env.CI,'1');assert.ok(outer.isolation.filesystem.includes('bubblewrap'));
  assert.equal(exec('ip',['route','show']).trim(),'');assert.equal(exec('ip',['-j','link','show']).includes('eth0'),false);
  // Minimal filesystem must not expose host account/private-data directories.
  assert.equal(existsSync('/home/sf/.local/share/holochain-video'),false);
  report.versions.holochain=exec('holochain',['--version']).trim();assert.match(report.versions.holochain,/^holochain 0\.7\.0$/);
  stage='start-conductors';for(let i=0;i<3;i++)await startConductor(i);
  stage='build-production';const production=build('dna/video_catalogue/Cargo.toml','production');
  stage='build-probe';const probe=build('tests/authority-probe/Cargo.toml','probe');production.probe=probe.probe;
  stage='build-original-sprint6';const original=build('acceptance-sprint6/Cargo.toml','sprint6');
  const old=pack('sprint6',original,null),empty=pack('empty',production,[]),emptyProbe=pack('empty-probe',production,[],true);
  assert.equal(empty.hash,emptyProbe.hash,'test coordinator must not change integrity DNA identity');
  report.dna={sprint6Revision:SPRINT6_REVISION,sprint6:old.hash,empty:empty.hash,productionIntegrityWasmSha256:hashFile(production.integrity),probePreservesProductionDnaHash:true};save();
  const agents=await Promise.all(admins.map(a=>a.generateAgentPubKey()));report.agents=agents.map((key,i)=>({name:['Alice','Bob','Charlie'][i],publicKey:b64(key)}));
  assert.equal(new Set(agents.map(b64)).size,3);
  const configA=[];for(let i=0;i<3;i++)configA.push(await provision(admins[i],'empty',agents[i],emptyProbe.happ,true));
  const [alice0,bob0,charlie0]=configA;
  const emptyHash=await call(alice0,'submit_video_proposal',proposalInput('empty'));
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
  const users=[];for(let i=0;i<3;i++)users.push(await provision(admins[i],'configured',agents[i],configuredProbe.happ,i===1));
  const [alice,bob,charlie]=users;
  await check('distinct-signed-publisher-identities','signing',async()=>{
    for(const u of users)assert.equal(b64(await call(u,'my_agent_key')),b64(u.agent));
  });
  let aliceHash,bobHash;
  await check('alice-and-bob-create-author-bound-proposals','coordinator',async()=>{
    aliceHash=await call(alice,'submit_video_proposal',proposalInput('Alice',{publisher:b64(bob.agent),status:'approved',rights_verified:true,publicly_playable:true}));
    bobHash=await call(bob,'submit_video_proposal',proposalInput('Bob',{publisher:b64(alice.agent),status:'approved',rights_verified:true,publicly_playable:true}));
    for(const [u,hash] of [[alice,aliceHash],[bob,bobHash]]){
      const p=await call(u,'get_video_proposal',hash);assert.equal(p.proposal.publisher,b64(u.agent));assert.equal(p.proposal.status,'awaiting_review');assert.equal(p.proposal.rights_verified,false);assert.equal(p.proposal.publicly_playable,false);
    }
  });
  await eventually(()=>call(bob,'get_video_proposal',aliceHash),v=>!!v);
  await eventually(()=>call(charlie,'get_video_proposal',aliceHash),v=>!!v);
  await check('publisher-lists-own-records-only','coordinator',async()=>{
    for(const [u,hash] of [[alice,aliceHash],[bob,bobHash]]){const list=await call(u,'my_video_proposals');assert.equal(list.length,1);assert.equal(b64(list[0].action_hash),b64(hash));assert.equal(list[0].proposal.publisher,b64(u.agent));}
  });
  for(const [u,other,name] of [[alice,bob,'Alice'],[bob,alice,'Bob']]){
    await reject(name+'-signed-as-other-agent-denied','signing',()=>call(u,'my_agent_key',null,false,other.credentials),/zome_call_unauthorized|BadCapGrant|not authorized/i);
    await reject(name+'-raw-publisher-forgery-denied','integrity',()=>call(u,'raw_proposal',proposalEntry(u,{publisher:b64(other.agent)}),true),/proposal publisher is not the signed action author/);
    for(const fields of [{status:'approved'},{rights_verified:true},{publicly_playable:true}])await reject(name+'-raw-approval-'+Object.keys(fields)[0]+'-denied','integrity',()=>call(u,'raw_proposal',proposalEntry(u,fields),true),/publication\/rights approval cannot be self-asserted/);
  }
  await reject('malformed-proposal-integrity-denied','integrity',()=>call(alice,'raw_proposal',proposalEntry(alice,{source_sha256:'not-a-checksum'}),true),/source SHA-256 must be lowercase hex/);
  await check('raw-valid-control-enters-real-integrity','integrity',()=>call(bob,'raw_proposal',proposalEntry(bob),true));
  await check('publisher-and-reviewer-grants-explicitly-listed','capability',async()=>{
    assert.deepEqual(normalScope(alice.productionGrant.cap_grant.functions),normalScope(catalogueGrantScope(false)));assert.deepEqual(normalScope(bob.productionGrant.cap_grant.functions),normalScope(catalogueGrantScope(true)));
    report.grantScopes={publisher:normalScope(alice.productionGrant.cap_grant.functions),reviewer:normalScope(bob.productionGrant.cap_grant.functions),testProbeSeparate:true};
  });
  await reject('publisher-default-grant-cannot-review','capability',()=>call(alice,'submit_rights_review',{...reviewInput(aliceHash),reviewer:b64(bob.agent)}),/zome_call_unauthorized|BadCapGrant|not authorized/i);
  await reject('charlie-default-grant-cannot-review','capability',()=>call(charlie,'submit_rights_review',reviewInput(aliceHash)),/zome_call_unauthorized|BadCapGrant|not authorized/i);
  await admins[2].authorizeSigningCredentials(charlie.cell,catalogueGrantScope(true));const charlieReview=getSigningCredentials(charlie.cell);
  await reject('signing-permission-does-not-create-reviewer-authority','coordinator',()=>call(charlie,'submit_rights_review',reviewInput(aliceHash),false,charlieReview),/Not an authorised reviewer/);
  await reject('charlie-raw-review-integrity-denied','integrity',()=>call(charlie,'raw_review',reviewEntry(charlie,aliceHash),true),/author not in DNA reviewer allowlist/);
  await reject('alice-raw-self-review-integrity-denied','integrity',()=>call(alice,'raw_review',reviewEntry(alice,aliceHash),true),/author not in DNA reviewer allowlist/);
  await reject('allowlisted-bob-self-review-coordinator-denied','coordinator',()=>call(bob,'submit_rights_review',reviewInput(bobHash)),/Cannot review own proposal/);
  await reject('allowlisted-bob-self-review-integrity-denied','integrity',()=>call(bob,'raw_review',reviewEntry(bob,bobHash),true),/publisher cannot review own proposal/);
  let first,second;
  await check('independent-bob-records-conflicting-findings','coordinator',async()=>{
    first=await call(bob,'submit_rights_review',reviewInput(aliceHash));
    second=await call(bob,'submit_rights_review',{...reviewInput(aliceHash),finding:'rejected',reason_code:'missing_rights'});
    assert.notEqual(b64(first),b64(second));
  });
  const found=await eventually(()=>call(alice,'get_rights_reviews',aliceHash),v=>v.length===2);
  await check('independent-conductor-retrieves-attributed-findings','peer-read',async()=>{
    assert.deepEqual(found.map(x=>x.review.finding).sort(),['evidence_checked','rejected']);
    for(const r of found){assert.equal(r.review.reviewer,b64(bob.agent));assert.equal(b64(r.review.proposal_hash),b64(aliceHash));assert.equal(r.review.grants_playback,false);assert.equal(r.review.grants_export,false);}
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
  await reject('reviewer-grant-cannot-call-test-coordinator','capability',()=>call(bob,'raw_review',reviewEntry(bob,aliceHash),true,bob.credentials),/zome_call_unauthorized|BadCapGrant|not authorized/i);
  await reject('missing-grant-denied','capability',()=>call(bob,'my_agent_key',null,false,{...bob.credentials,capSecret:undefined}),/zome_call_unauthorized|BadCapGrant|not authorized/i);
  await reject('invalid-grant-denied','capability',()=>call(bob,'my_agent_key',null,false,{...bob.credentials,capSecret:new Uint8Array(randomBytes(64))}),/zome_call_unauthorized|BadCapGrant|not authorized/i);
  await bob.admin.revokeZomeCallCapability({cell_id:bob.cell,action_hash:bob.productionGrant.action_hash});
  await reject('revoked-disposable-grant-denied','capability',()=>call(bob,'my_agent_key'),/zome_call_unauthorized|BadCapGrant|not authorized/i);
  await check('findings-never-authorise-publication','peer-read',async()=>{
    const p=await call(alice,'get_video_proposal',aliceHash);assert.equal(p.proposal.publicly_playable,false);assert.equal(p.proposal.rights_verified,false);assert.equal(p.proposal.status,'awaiting_review');assert.equal((await call(alice,'get_rights_reviews',aliceHash)).length,2);
  });
  report.status='PASS';
}catch(error){report.error={stage,diagnostic:stage==='start-conductors'?error.message.replaceAll(temp,'<temporary>').slice(0,1200):undefined,code:String(error.message).startsWith('tool_failed:')?error.message:'acceptance_failed'};console.log('FAIL '+stage);process.exitCode=1;}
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
