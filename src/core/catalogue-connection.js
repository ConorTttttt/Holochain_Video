// Live Holochain 0.7 App API client. No AdminWebsocket or secret keys in the
// browser. Connection is opt-in; token is supplied by user per session and
// never saved. The conductor performs normal zome-call signing.
import { AppWebsocket, CellType, encodeHashToBase64 } from '@holochain/client';
import { installLocalSigningGrant } from './catalogue-auth.js';

export function parseLocalConductorPort(port) {
  const num = Number(port);
  if (!/^\d{4,5}$/.test(String(port)) || !Number.isInteger(num) || num < 1024 || num > 65535) {
    throw new Error('Enter a local Holochain App API port between 1024 and 65535.');
  }
  return num;
}

export function selectVideoCatalogueCell(appInfo) {
  const roles = appInfo?.cell_info?.video_catalogue;
  if (!Array.isArray(roles)) throw new Error('The connected hApp has no video_catalogue role.');
  // Holochain 0.7 AppInfo wire variants differ between client releases.
  // Accept explicit {type,value} and tagged-object {provisioned:{cell_id}}
  // representations; derive identity from the signed cell itself.
  const provisioned=roles.map(c=>
    c?.type === CellType.Provisioned ? c.value :
    c?.[CellType.Provisioned] ?? c?.provisioned ?? c?.Provisioned ?? null
  ).find(v=>Array.isArray(v?.cell_id) && v.cell_id.length===2);
  if (!provisioned) throw new Error('No provisioned video_catalogue DNA cell and agent were returned.');
  const cell_id=provisioned.cell_id;
  const agent=cell_id[1];
  if (!(agent instanceof Uint8Array) || !(cell_id[0] instanceof Uint8Array) ||
      (appInfo.agent_pub_key instanceof Uint8Array &&
       (appInfo.agent_pub_key.length!==agent.length ||
        appInfo.agent_pub_key.some((x,i)=>x!==agent[i])))) {
    throw new Error('Catalogue cell agent does not match conductor identity.');
  }
  return { cell_id, agent };
}

export async function connectVideoCatalogue({
  port, token, authBundle = null, connect = AppWebsocket.connect,
  installGrant = installLocalSigningGrant
}) {
  const safePort = parseLocalConductorPort(port);
  if (typeof token !== 'string' || token.trim().length < 8 ||
      token.length > 8192 || /[\r\n]/.test(token)) throw new Error('Provide a valid app-scoped Holochain authentication token.');
  const ws = await connect({
    url: new URL('ws://127.0.0.1:' + safePort),
    token: token.trim(),
    wsClientOptions: { origin: 'http://127.0.0.1:5173' }
  });
  try {
    const info = await ws.appInfo();
    const { cell_id, agent } = selectVideoCatalogueCell(info);
    if (authBundle) installGrant(authBundle, cell_id);
    return {
      app: ws,
      appId: String(info.installed_app_id),
      cell_id,
      agent,
      agentB64: encodeHashToBase64(agent)
    };
  } catch (error) {
    try { await ws.client.close(); } catch {}
    throw error;
  }
}

export function catalogueZomeCall(connection, fn_name, payload) {
  if (!['my_agent_key','my_video_proposals','submit_video_proposal','get_video_proposal',
         'my_reviewer_authority','submit_rights_review','get_rights_reviews'].includes(fn_name)) {
    throw new Error('Unsupported catalogue zome function');
  }
  return connection.app.callZome({
    cell_id: connection.cell_id,
    zome_name: 'video_catalogue',
    fn_name,
    provenance: connection.agent,
    payload
  }, 30000);
}

export async function closeVideoCatalogue(connection) {
  if (!connection) return;
  await connection.app.client.close();
}
