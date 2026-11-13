#!/usr/bin/env node
// Explicit, LOCAL-ADMIN developer setup. Creates a new agent/app and a
// cell-scoped signing grant. The resulting file contains sensitive credentials:
// it is mode 0600, gitignored, and must be DELETED after local testing.
// This is NOT a production identity/security provisioning service.
import { AdminWebsocket, CellType, encodeHashToBase64, decodeHashFromBase64 } from '@holochain/client';
import { promises as fs } from 'node:fs';
import { resolve } from 'node:path';
import { catalogueGrantScope } from './catalogue-grant-scope.mjs';
import { authorizeRevocableSigningCredentials } from './catalogue-signing-grant.mjs';

function args(argv) {
  const found = {};
  const reviewer = argv.includes('--reviewer');
  argv = argv.filter(arg => arg !== '--reviewer');
  for (let i=0;i<argv.length;i+=2) {
    const key=argv[i];
    if (!['--admin','--app','--happ','--output','--agent-key'].includes(key) ||
        !argv[i+1] || found[key]) {
      throw new Error('Usage: npm run catalogue:setup -- --admin 65000 --app 65001 --happ dna/video_catalogue/workdir/video_catalogue.happ --output .local-catalogue-auth.json');
    }
    found[key]=argv[i+1];
  }
  for(const k of ['--admin','--app','--happ','--output'])
    if(!found[k]) throw new Error('Missing '+k);
  for(const k of ['--admin','--app']) {
    const n=Number(found[k]);
    if (!Number.isSafeInteger(n) || n<1024 || n>65535) throw new Error('Invalid local port: '+k);
    found[k]=n;
  }
  return {admin:found['--admin'],app:found['--app'],happ:resolve(found['--happ']),
    output:resolve(found['--output']),reviewer,agentKey:found['--agent-key'] || null};
}
const encode = bytes => Buffer.from(bytes).toString('base64');

async function main() {
  const settings=args(process.argv.slice(2));
  await fs.access(settings.happ);
  // Preflight destination to avoid setting up another agent/grant when
  // the caller is merely trying to overwrite an existing credentials file.
  try { await fs.access(settings.output); throw new Error('Output auth file exists: choose a new one.'); }
  catch(e){ if(e.code!=='ENOENT') throw e; }
  let admin;
  try {
    admin=await AdminWebsocket.connect({
      url:new URL('ws://127.0.0.1:'+settings.admin),
      wsClientOptions:{origin:'http://127.0.0.1:5173'}
    });
    const agent=settings.agentKey ? decodeHashFromBase64(settings.agentKey) : await admin.generateAgentPubKey();
    if (!(agent instanceof Uint8Array) || agent.length!==39) {
      throw new Error('The provided --agent-key is not a Holochain AgentPubKey');
    }
    const info=await admin.installApp({
      source:{type:'path',value:settings.happ},
      agent_key:agent,
      installed_app_id:'video_catalogue'
    });
    await admin.enableApp({installed_app_id:'video_catalogue'});
    const cell=info.cell_info?.video_catalogue?.find(x=>x.type===CellType.Provisioned)?.value?.cell_id;
    if(!cell || cell.length!==2) throw Error('Installed hApp did not create a video_catalogue cell');
    // This is a cell-scoped developer grant. Do not copy its secret key to
    // production browsers; production should use a trusted runtime/keystore.
    // One single-function grant per permitted function so that a later
    // rotation can actually revoke it on Holochain 0.7.0.
    const { credentials }=await authorizeRevocableSigningCredentials(admin, cell, catalogueGrantScope(settings.reviewer));
    if(!credentials) throw Error('Admin signing grant was not available in the local client');
    await admin.attachAppInterface({
      port:settings.app,
      allowed_origins:'http://127.0.0.1:5173'
    });
    // Default tokens expire in 30 seconds and are single-use. The local
    // developer UI needs enough time to import credentials and reconnect.
    const issued=await admin.issueAppAuthenticationToken({
      installed_app_id:'video_catalogue', expiry_seconds:3600, single_use:false
    });
    const payload={
      schema:'holochain-video.local-app-auth.v1',appId:'video_catalogue',port:settings.app,
      token:issued.token,cellId:cell.map(encodeHashToBase64),
      credentials:{
        capSecret:encode(credentials.capSecret),
        signingKey:encode(credentials.signingKey),
        keyPair:{
          publicKey:encode(credentials.keyPair.publicKey),
          privateKey:encode(credentials.keyPair.privateKey)
        }
      }
    };
    await fs.writeFile(settings.output,JSON.stringify(payload,null,2)+'\n',{mode:0o600,flag:'wx'});
    await fs.chmod(settings.output,0o600);
    console.log('Local catalogue hApp installed for agent '+encodeHashToBase64(agent));
    console.log('Import the private auth file in the Catalogue proposals tab: '+settings.output);
    console.log('KEEP IT SECRET. Do not share/upload/commit the file. Delete it after testing.');
  } finally {
    try { await admin?.client?.close(); } catch {}
  }
}
main().catch(e=>{
  console.error('Local Holochain setup failed. Check arguments, local conductor and private output file; no conductor error details displayed.');
  process.exitCode=1;
});
