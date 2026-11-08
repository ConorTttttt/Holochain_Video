// Live Holochain 0.7 App API client. No AdminWebsocket or secret keys in the
// browser. Connection is opt-in; token is supplied by user per session and
// never saved. The conductor performs normal zome-call signing.
import { AppWebsocket, CellType, encodeHashToBase64 } from '@holochain/client';
import { installLocalSigningGrant, parseAppAuthToken } from './catalogue-auth.js';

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
    throw new Error('Signing credentials do not match the installed cell: catalogue cell agent differs from the authenticated installed app agent.');
  }
  return { cell_id: provisioned.value.cell_id, agent: appInfo.agent_pub_key };
}

// Never echo the underlying message: it can include connection detail.
export function classifyConnectError(error) {
  const msg = String(error?.message ?? error);
  if (/invalid app authentication token|authentication token/i.test(msg)) {
    return new Error('Authentication token expired, already used, or rejected by conductor. Run npm run catalogue:renew and import the renewed file.');
  }
  return new Error('Unable to reach local Holochain App API on that port (is the conductor running with an App API interface?).');
}

export async function connectVideoCatalogue({
  port, token, authBundle = /** @type {ReturnType<typeof import('./catalogue-auth.js').parseCatalogueAuthFile> | null} */ (null), connect = AppWebsocket.connect,
  installGrant = installLocalSigningGrant
}) {
  const safePort = parseLocalConductorPort(port);
  const appToken = parseAppAuthToken(token);
  let ws;
  try {
    ws = await connect({
      url: new URL('ws://127.0.0.1:' + safePort),
      token: appToken,
      wsClientOptions: { origin: 'http://127.0.0.1:5173' }
    });
  } catch (error) {
    throw classifyConnectError(error);
  }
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
