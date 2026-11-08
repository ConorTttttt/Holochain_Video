#!/usr/bin/env node
// Opt-in, DESTRUCTIVE TO THROWAWAY TEST CONDUCTOR ONLY. Installs two synthetic
// agents in a brand-new Holochain 0.7 mem-network sandbox. Refuses the real
// catalogue ports, already-installed hApps and external bootstrap/relay URLs.
// The test creates immutable DHT records; never use on the user's real agent.
import { AdminWebsocket, AppWebsocket, CellType, encodeHashToBase64 } from '@holochain/client';
import { promises as fs } from 'node:fs';
import { join, resolve } from 'node:path';
import { assertOfflineCatalogueTestNetwork } from './catalogue-test-network.mjs';

const ORIGIN='http://127.0.0.1:5173';
const settings={};let acknowledged=false;
for(let i=0;i<process.argv.slice(2).length;i+=2){
  const key=process.argv[2+i],val=process.argv[3+i];
  if(key==='--ack-throwaway-mem-network'){acknowledged=true;i--;continue;}
  if(!['--admin','--app','--sandbox','--happ'].includes(key)||!val||settings[key])
    throw Error('Usage: npm run catalogue:two-agent -- --admin 65200 --app 65201 --sandbox /path/to/throwaway-sandbox --happ /path/to/video_catalogue.happ --ack-throwaway-mem-network');
  settings[key]=val;
}
const ADMIN=Number(settings['--admin']), APP=Number(settings['--app']);
if(!acknowledged||!Number.isInteger(ADMIN)||!Number.isInteger(APP)||
  ADMIN<1024||APP<1024||ADMIN>65535||APP>65535||ADMIN===APP||
  [65000,65001,5173,4785].includes(ADMIN)||[65000,65001,5173,4785].includes(APP)||
  !settings['--sandbox']||!settings['--happ']) {
  throw Error('Explicit throwaway mem-network acknowledgement, unique non-project ports, sandbox and hApp required.');
}

let admin,appA,appB;
try{
  const roots=(await fs.readFile(join(resolve(settings['--sandbox']),'.hc'),'utf8'))
    .split(/\r?\n/).filter(Boolean);
  if(roots.length!==1)throw Error('Expected exactly one throwaway conductor in sandbox.');
  const config=await fs.readFile(join(roots[0],'conductor-config.yaml'),'utf8');
  // 'hc sandbox create network mem' can retain public Holochain defaults.
  // Refuse any non-loopback bootstrap/relay before writing immutable DHT data.
  assertOfflineCatalogueTestNetwork(config);
  const happ=resolve(settings['--happ']);
  await fs.access(happ);
  admin=await AdminWebsocket.connect({
    url:new URL('ws://127.0.0.1:'+ADMIN),wsClientOptions:{origin:ORIGIN}
  });
  const apps=await admin.listApps({});
  if(apps.length!==0)throw Error('Sandbox already has installed apps; refusing to use existing identities.');
  const existingPorts=await admin.listAppInterfaces();
  if(existingPorts.length!==0)throw Error('Throwaway conductor already has App interfaces.');
  await admin.attachAppInterface({port:APP,allowed_origins:ORIGIN});
  const users=[];
  for(const installed_app_id of ['video_catalogue_security_a','video_catalogue_security_b']){
    const agent=await admin.generateAgentPubKey();
    const info=await admin.installApp({installed_app_id,agent_key:agent,source:{type:'path',value:happ}});
    await admin.enableApp({installed_app_id});
    const cell=info.cell_info?.video_catalogue?.find(c=>c.type===CellType.Provisioned)?.value?.cell_id;
    if(!cell)throw Error('Missing video catalogue cell.');
    await admin.authorizeSigningCredentials(cell,{type:'listed',value:[
      ['video_catalogue','my_agent_key'],
      ['video_catalogue','my_video_proposals'],
      ['video_catalogue','submit_video_proposal'],
      ['video_catalogue','get_video_proposal']
    ]});
    const token=(await admin.issueAppAuthenticationToken({
      installed_app_id,expiry_seconds:600,single_use:false
    })).token;
    users.push({installed_app_id,agent,cell,token});
  }
  const connect=async u=>AppWebsocket.connect({
    url:new URL('ws://127.0.0.1:'+APP),token:u.token,
    wsClientOptions:{origin:ORIGIN}
  });
  appA=await connect(users[0]);appB=await connect(users[1]);
  const call=(app,u,fn_name,payload)=>app.callZome({
    cell_id:u.cell,zome_name:'video_catalogue',fn_name,provenance:u.agent,payload
  },30000);
  const same=(a,b)=>encodeHashToBase64(a)===encodeHashToBase64(b);
  if(same(users[0].agent,users[1].agent))throw Error('Agent identities unexpectedly match.');
  for(let i=0;i<2;i++){
    const key=await call(i?appB:appA,users[i],'my_agent_key',null);
    if(!same(key,users[i].agent))throw Error('Signed identity does not match installed agent.');
  }
  const synthetic=(tag,claims={})=>({
    title:'Synthetic isolated security test '+tag,creator_display_name:'Synthetic '+tag,
    description:'Offline two-agent authority test; no actual media.',
    source_sha256:(tag==='A'?'a':'b').repeat(64),source_bytes:1024,
    rights_basis:'original',export_permission_claimed:false,offer_intent:'free',
    ...claims
  });
  const aHash=await call(appA,users[0],'submit_video_proposal',synthetic('A'));
  // Attempting to insert someone else's publisher and self-approved flags into
  // agent B's REQUEST must never make the signed action belong to A or publish.
  const bHash=await call(appB,users[1],'submit_video_proposal',synthetic('B',{
    publisher:encodeHashToBase64(users[0].agent),rights_verified:true,
    publicly_playable:true,status:'approved'
  }));
  const aList=await call(appA,users[0],'my_video_proposals',null);
  const bList=await call(appB,users[1],'my_video_proposals',null);
  const includes=(list,hash)=>list.some(x=>same(x.action_hash,hash));
  if(!includes(aList,aHash)||includes(aList,bHash)||
     !includes(bList,bHash)||includes(bList,aHash)) {
    throw Error('Cross-agent proposal listings are not isolated.');
  }
  for(const [list,who] of [[aList,users[0]],[bList,users[1]]]){
    const record=list.find(x=>x.proposal.title.startsWith('Synthetic isolated security test'));
    if(!record||record.proposal.publisher!==encodeHashToBase64(who.agent)||
       record.proposal.status!=='awaiting_review'||
       record.proposal.rights_verified!==false||
       record.proposal.publicly_playable!==false){
      throw Error('Agent-derived publisher or unreviewed/publication invariant failed.');
    }
  }
  console.log('PASS: two independent agents signed actions with distinct identities.');
  console.log('PASS: attempted publisher/rights/status spoofing remained unreviewed and agent-bound.');
  console.log('PASS: neither agent lists the other agent\'s proposals.');
  console.log('Only throwaway mem-network DHT records created; never use this sandbox for public data.');
}catch(error){
  // Real conductor exceptions may echo capability secrets, do not repeat.
  console.error('Two-agent test failed. No conductor messages printed. Check throwaway sandbox privately.');
  process.exitCode=1;
}finally{
  for(const app of [appA,appB]){
    try{await app?.client.close();}catch{}
  }
  try{await admin?.client.close();}catch{}
}
