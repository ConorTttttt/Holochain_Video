#!/usr/bin/env node
// Dev-only, non-destructive-first capability grant rotation for an EXISTING
// video_catalogue cell. No agent generation, app install or DNA migration.
// Default is an audit. --apply authorises a new revocable credential and
// revokes ONLY the grants assigned to the old signing key, by action hash.
// Credentials whose grant lists several functions (issued before the 0.7.0
// revocation fix, see catalogue-signing-grant.mjs) are refused: the 0.7.0
// conductor cannot revoke them at runtime, so nothing is written.
import { AdminWebsocket, CellType, encodeHashToBase64, setSigningCredentials } from '@holochain/client';
import { promises as fs } from 'node:fs';
import { resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseCatalogueAuthFile } from '../src/core/catalogue-auth.js';
import { connectVideoCatalogue, catalogueZomeCall, closeVideoCatalogue } from '../src/core/catalogue-connection.js';

import { catalogueGrantScope } from './catalogue-grant-scope.mjs';
import { GrantAuditError, findSignerGrants, assertRuntimeRevocable,
  authorizeRevocableSigningCredentials, revokeSignerGrants, isCapabilityDenial } from './catalogue-signing-grant.mjs';
export { GrantAuditError };

const APP = 'video_catalogue';
const ORIGIN = 'http://127.0.0.1:5173';
const b64 = x => Buffer.from(x).toString('base64');
const isSame = (a,b) => a && b && a.length === b.length &&
  timingSafeEqual(Buffer.from(a),Buffer.from(b));
const equalCell = (a,b) => Array.isArray(a) && Array.isArray(b) &&
  a.length===2 && b.length===2 && a.every((v,i)=>b64(v)===b64(b[i]));

// Legacy single-grant finder (credentials issued as ONE multi-function grant,
// before the 0.7.0 revocation fix). Rotation now audits with auditOldSigner.
// Holochain 0.7's ListCapabilityGrants deliberately returns a DESENSITIZED
// grant: no cap secret is sent to Admin API clients. Match the existing
// signing-key assignee instead, and require exactly one active grant for that
// signer+cell+tag. Never guess an action hash on an ambiguous match.
export function findOldGrant(groups, cellId, oldCredentials) {
  if (!Array.isArray(groups)) throw new GrantAuditError('unexpected_grant_listing');
  const matches=[];
  for (const group of groups) {
    if (!Array.isArray(group) || group.length!==2 || !Array.isArray(group[1])) {
      throw new GrantAuditError('unexpected_grant_listing');
    }
    const [cell,grants]=group;
    if (!equalCell(cell,cellId)) continue;
    for (const item of grants) {
      const grant=item?.cap_grant;
      // IMPORTANT: the 0.7.0 *desensitized* CapAccessInfo is a struct:
      // { access_type: 'Assigned', assignees: [AgentPubKey, ...] }.
      // It is NOT the input grant's { type:'assigned', value:{secret,assignees} }.
      const access=grant?.access;
      if (item?.revoked_at != null || grant?.tag!=='zome-call-signing-key') continue;
      // Holochain 0.7 uses a display string for CapAccessInfo.access_type;
      // accept the Assigned variant independent of title/lowercase casing.
      // All other types remain ineligible, even if they contain assignees.
      const assignees=access?.assignees;
      if (!Array.isArray(assignees) ||
          !assignees.some(key=>isSame(key,oldCredentials.signingKey))) continue;
      if (typeof access.access_type!=='string' ||
          access.access_type.toLowerCase()!=='assigned') {
        throw new GrantAuditError('matching_signer_unrecognised_access_type');
      }
      if (!(item.action_hash instanceof Uint8Array) || item.action_hash.length!==39) {
        throw new GrantAuditError('invalid_action_hash');
      }
      matches.push(item);
    }
  }
  if (!matches.length) throw new GrantAuditError('no_active_signing_key_match');
  if (matches.length!==1) throw new GrantAuditError('ambiguous_signing_key_match');
  return matches[0];
}

// Every active grant of the old signer must be one the 0.7.0 conductor can
// actually revoke at runtime ('all' or exactly one listed function); a grant
// listing several functions is refused before anything is written.
export function auditOldSigner(groups, cellId, oldCredentials) {
  const { active } = findSignerGrants(groups, cellId, oldCredentials.signingKey);
  return { active: assertRuntimeRevocable(active) };
}

export async function rotate({ adminPort, input, output, apply=false, reviewer=false }) {
  let stage='preflight', admin, conn;
  try {
    if (!Number.isInteger(adminPort) || adminPort<1024 || adminPort>65535) throw new Error('Invalid admin port.');
    if (resolve(input)===resolve(output)) throw new Error('Output must be a new file.');
    const stat=await fs.lstat(input);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size>16384 || (stat.mode & 0o077)) {
      throw new Error('Input must be a private ordinary file, no larger than 16 KiB.');
    }
    const original=JSON.parse(await fs.readFile(input,'utf8'));
    const old=parseCatalogueAuthFile(original);
    try { await fs.lstat(output); throw new Error('Output exists: choose a fresh filename.'); }
    catch(e){if(e.code!=='ENOENT')throw e;}
    stage='admin connection';
    admin=await AdminWebsocket.connect({
      url:new URL('ws://127.0.0.1:'+adminPort),
      wsClientOptions:{origin:ORIGIN}
    });
    const apps=await admin.listApps({});
    const app=apps.find(a=>a.installed_app_id===APP);
    if (!app || apps.filter(a=>a.installed_app_id===APP).length!==1) {
      throw new Error('Expected one installed catalogue app.');
    }
    const cell=app.cell_info?.video_catalogue?.find(c=>c.type===CellType.Provisioned)?.value?.cell_id;
    if (!cell || old.cellId[0]!==encodeHashToBase64(cell[0]) ||
        old.cellId[1]!==encodeHashToBase64(cell[1])) {
      throw new Error('Auth file belongs to a different installed cell.');
    }
    stage='capability grant audit';
    // Holochain 0.7.0's include_revoked:false listing returns no grants at
    // all; include everything and filter revoked_at locally. Never match by
    // cap secret: it is absent from the desensitised listing.
    const listGrants=()=>admin.listCapabilityGrants({installed_app_id:APP,include_revoked:true});
    const oldSigner=auditOldSigner(await listGrants(), cell, old.credentials);
    if (!apply) return {audited:true,rotated:false,agent:old.cellId[1],grants:oldSigner.active.length};
    // The listing is intentionally secret-free. Before altering any grant,
    // prove these private credentials can still authorise a read-only signed
    // call for this SAME cell. Combined with the unique assignee match this
    // prevents revoking a different grant that merely shares a signer.
    stage='verify existing grant before rotation';
    const oldToken=await admin.issueAppAuthenticationToken({
      installed_app_id:APP,expiry_seconds:120,single_use:false
    });
    const proofBundle={...old,token:oldToken.token};
    let proofConnection;
    try {
      proofConnection=await connectVideoCatalogue({
        port:old.port,token:oldToken.token,authBundle:proofBundle
      });
    } finally {
      if (proofConnection) await closeVideoCatalogue(proofConnection).catch(()=>{});
    }
    stage='new signing grant';
    // A fresh signing key + secret, scoped explicitly to the selected catalogue role.
    const { credentials: fresh }=await authorizeRevocableSigningCredentials(admin,cell,catalogueGrantScope(reviewer));
    if (!fresh || isSame(fresh.capSecret,old.credentials.capSecret) ||
        isSame(fresh.signingKey,old.credentials.signingKey)) {
      throw new Error('Fresh grant must have a distinct signer and secret.');
    }
    const issued=await admin.issueAppAuthenticationToken({
      installed_app_id:APP,expiry_seconds:3600,single_use:false
    });
    const next={...original,token:issued.token,credentials:{
      capSecret:b64(fresh.capSecret),signingKey:b64(fresh.signingKey),
      keyPair:{publicKey:b64(fresh.keyPair.publicKey),privateKey:b64(fresh.keyPair.privateKey)}
    }};
    const newBundle=parseCatalogueAuthFile(next);
    stage='save replacement credentials';
    await fs.writeFile(output,JSON.stringify(next,null,2)+'\n',{mode:0o600,flag:'wx'});
    // The output is durable BEFORE the old grant is revoked.
    stage='verify replacement signing';
    conn=await connectVideoCatalogue({port:old.port,token:newBundle.token,authBundle:newBundle});
    await catalogueZomeCall(conn,'my_video_proposals',null);
    stage='revoke matched old grant';
    await revokeSignerGrants(admin,cell,oldSigner.active,listGrants);
    stage='verify old credentials fail';
    // Only the conductor's BadCapGrant refusal proves revocation; transport
    // errors, timeouts or other refusals must not be mistaken for it.
    let oldRejected=false;
    try {
      setSigningCredentials(cell,old.credentials);
      await conn.app.callZome({cell_id:cell,zome_name:'video_catalogue',fn_name:'my_agent_key',
        provenance:conn.agent,payload:null},30000);
    } catch(error) { oldRejected=isCapabilityDenial(error); }
    finally { setSigningCredentials(cell,newBundle.credentials); }
    if (!oldRejected) throw new Error('Old signing credentials were not refused with a capability denial.');
    stage='verify replacement still works';
    await catalogueZomeCall(conn,'my_agent_key',null);
    return {audited:true,rotated:true,agent:old.cellId[1],output};
  } catch(error) {
    // Do not print e.message: real conductor errors can contain the cap secret.
    if (error instanceof GrantAuditError) {
      throw new Error('Rotation audit: '+error.code+'. No credentials displayed.'+
        (error.code==='legacy_multi_function_grant_not_revocable' ?
          ' This credential was issued as one multi-function grant, which the Holochain 0.7.0 admin revocation cannot disable at runtime; nothing was changed. See docs/release/rc-sprint1-holochain-acceptance.md.' : ''));
    }
    throw new Error('Rotation stopped during '+stage+'. No secret values printed. '+
      (stage==='preflight' ? 'Check arguments/private file permissions.' :
       'Inspect locally; if a new file exists, keep it safely until resolved.'));
  } finally {
    if(conn) await closeVideoCatalogue(conn).catch(()=>{});
    if(admin) await admin.client.close().catch(()=>{});
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  (async()=>{
    const argv=process.argv.slice(2);
    const opts={};let apply=false, reviewer=false;
    for(let i=0;i<argv.length;i++){
      const k=argv[i];if(k==='--reviewer'){reviewer=true;continue;}if(k==='--apply'){apply=true;continue;}
      if(!['--admin','--input','--output'].includes(k)||!argv[i+1]||opts[k])
        throw new Error('Usage: npm run catalogue:grant-rotate -- --admin 65000 --input OLD.json --output NEW.json [--apply]');
      opts[k]=argv[++i];
    }
    if(!opts['--admin']||!opts['--input']||!opts['--output']) throw new Error('Supply --admin, --input and --output.');
    const result=await rotate({adminPort:Number(opts['--admin']),input:resolve(opts['--input']),
      output:resolve(opts['--output']),apply,reviewer});
    console.log(result.rotated ?
      'ROTATED: new grant and signing key verified; matched old grant revoked and refused.' :
      'AUDIT OK: '+result.grants+' active grant(s) of this signer, each revocable on Holochain 0.7.0; run with --apply to rotate.');
    console.log('Agent identity preserved.');
    if(result.rotated) console.log('New private auth file (0600):',result.output);
  })().catch(e=>{console.error(e.message);process.exitCode=1;});
}
