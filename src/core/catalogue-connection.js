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
  if (appInfo?.installed_app_id !== 'video_catalogue') {
    throw new Error('Connected hApp is not the installed video_catalogue app.');
  }
  const roles = appInfo?.cell_info?.video_catalogue;
  if (!Array.isArray(roles)) throw new Error('The connected hApp has no video_catalogue role.');
  const provisioned = roles.find(c => c?.type === CellType.Provisioned);
  if (!provisioned || !Array.isArray(provisioned.value?.cell_id) ||
      provisioned.value.cell_id.length !== 2 ||
      !(appInfo.agent_pub_key instanceof Uint8Array)) {
    throw new Error('No provisioned video_catalogue DNA cell and agent were returned.');
  }
  if (encodeHashToBase64(provisioned.value.cell_id[1]) !== encodeHashToBase64(appInfo.agent_pub_key)) {
    throw new Error('Catalogue cell agent differs from the authenticated installed app agent.');
  }
  return { cell_id: provisioned.value.cell_id, agent: appInfo.agent_pub_key };
}

export async function connectVideoCatalogue({
  port, token, authBundle = /** @type {ReturnType<typeof import('./catalogue-auth.js').parseCatalogueAuthFile> | null} */ (null), connect = AppWebsocket.connect,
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
  if (!['my_agent_key','my_video_proposals','submit_video_proposal'].includes(fn_name)) {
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
