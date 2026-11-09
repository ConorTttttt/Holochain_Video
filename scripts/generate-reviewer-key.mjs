#!/usr/bin/env node
// Explicit admin-side generation of a *public* Holochain reviewer identity.
// No private key leaves the conductor's keystore; caller then puts the public
// key in the DNA governance allowlist BEFORE packaging and installing it.
import { AdminWebsocket, encodeHashToBase64 } from '@holochain/client';
const input=process.argv.slice(2);
if(input.length!==2 || input[0]!=='--admin' ||
  !/^\d{4,5}$/.test(input[1]) || +input[1]<1024 || +input[1]>65535){
  console.error('Usage: npm run catalogue:reviewer-key -- --admin 65000');
  process.exit(2);
}
let admin;
try{
  admin=await AdminWebsocket.connect({
    url:new URL('ws://127.0.0.1:'+input[1]),
    wsClientOptions:{origin:'http://127.0.0.1:5173'}
  });
  const agent=await admin.generateAgentPubKey();
  console.log('Reviewer PUBLIC agent key: '+encodeHashToBase64(agent));
  console.log('Set reviewer_agents in dna/video_catalogue/workdir/dna.yaml BEFORE packing the DNA.');
  console.log('Install the app for this generated key using catalogue:setup --agent-key <PUBLIC_AGENT_KEY>.');
  console.log('Its secret stays in this conductor keystore; do not use a different conductor to install it.');
}catch(e){
  console.error('Reviewer public-key generation failed. Check the local Admin API; no conductor error details displayed.');process.exitCode=1;
}finally{
  try{await admin?.client?.close();}catch{}
}
