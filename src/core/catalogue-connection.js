// Live Holochain 0.7 App API client. No AdminWebsocket in the browser.
// Connection is opt-in; the token is supplied per session and never saved.
// Zome calls are signed client-side with an imported, cell-scoped grant.
import { AppWebsocket, CellType, encodeHashToBase64 } from '@holochain/client';
import { installLocalSigningGrant, parseAppAuthToken } from './catalogue-auth.js';

// The App API interface only admits this origin (see catalogue:setup).
export const CATALOGUE_UI_ORIGIN = 'http://127.0.0.1:5173';

export function parseLocalConductorPort(port) {
  const num = Number(port);
  if (!/^\d{4,5}$/.test(String(port)) || !Number.isInteger(num) || num < 1024 || num > 65535) {
    throw new Error('Enter a local Holochain App API port between 1024 and 65535.');
  }
  return num;
}

// Browsers (incl. Electron renderers) use the native WebSocket, whose second
// argument is the *subprotocol list*: passing { origin } there makes Chrome
// throw "The subprotocol '[object Object]' is invalid" before any socket opens.
// The browser sets Origin itself and forbids overriding it. Only Node's `ws`
// accepts (and needs) an explicit origin option.
export function wsClientOptionsForRuntime(isBrowser = typeof document !== 'undefined') {
  return isBrowser ? undefined : { origin: CATALOGUE_UI_ORIGIN };
}

export class CatalogueError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CatalogueError';
    this.code = code;
  }
}

export function selectVideoCatalogueCell(appInfo) {
  if (appInfo?.installed_app_id !== 'video_catalogue') {
    throw new CatalogueError('app_not_found', 'Connected hApp is not the installed video_catalogue app.');
  }
  const roles = appInfo?.cell_info?.video_catalogue;
  if (!Array.isArray(roles)) throw new CatalogueError('wrong_cell', 'The connected hApp has no video_catalogue role.');
  const provisioned = roles.find(c => c?.type === CellType.Provisioned);
  if (!provisioned || !Array.isArray(provisioned.value?.cell_id) ||
      provisioned.value.cell_id.length !== 2 ||
      !(appInfo.agent_pub_key instanceof Uint8Array)) {
    throw new CatalogueError('wrong_cell', 'No provisioned video_catalogue DNA cell and agent were returned.');
  }
  if (encodeHashToBase64(provisioned.value.cell_id[1]) !== encodeHashToBase64(appInfo.agent_pub_key)) {
    throw new CatalogueError('wrong_cell', 'Signing credentials do not match the installed cell: catalogue cell agent differs from the authenticated installed app agent.');
  }
  return { cell_id: provisioned.value.cell_id, agent: appInfo.agent_pub_key };
}

// Conductor/zome messages can embed cap secrets (zome_call_unauthorized echoes
// the secret in hex), hashes and keys. Only ever show a scrubbed, bounded excerpt.
export function scrubConductorText(text) {
  return String(text ?? '')
    .replace(/[0-9a-fA-F]{32,}/g, '[redacted]')
    .replace(/[A-Za-z0-9+/_-]{40,}={0,2}/g, '[redacted]')
    .replace(/\[(?:\s*\d{1,3}\s*,){15,}\s*\d{1,3}\s*\]/g, '[redacted]')
    .slice(0, 240);
}

const BROWSER_SIDE = ' This is a browser-side problem; restarting the conductor will not fix it.';

// Maps any failure to a distinct, actionable message. Never echoes raw text
// that could contain tokens or signing material.
export function classifyCatalogueError(error) {
  if (error instanceof CatalogueError) return error;
  const name = String(error?.name ?? '');
  const msg = String(error?.message ?? error ?? '');
  const both = name + ' ' + msg;

  if (/CompileError|LinkError/.test(name) || /WebAssembly\.(instantiate|compile|Module)|Aborted\(CompileError/.test(msg) ||
      (/Content Security Policy/i.test(msg) && /wasm|WebAssembly/i.test(msg))) {
    return new CatalogueError('wasm_blocked', 'Holochain signing WebAssembly could not start in this browser (blocked by Content Security Policy or unsupported). Load the app from the current Vite dev server and hard-reload; the page CSP must include \'wasm-unsafe-eval\'.' + BROWSER_SIDE);
  }
  if (/Failed to construct 'WebSocket'|subprotocol/i.test(msg)) {
    return new CatalogueError('ws_client_invalid', 'The browser refused to create the App API WebSocket (invalid client options).' + BROWSER_SIDE);
  }
  if (name === 'SecurityError' || /Content Security Policy|connect-src/i.test(msg)) {
    return new CatalogueError('ws_csp_blocked', 'The page Content Security Policy blocked the WebSocket. Only the pinned App API ws://127.0.0.1:65001 is permitted.' + BROWSER_SIDE);
  }
  if (/InvalidTokenError/.test(name) || /invalid app authentication token/i.test(msg)) {
    return new CatalogueError('token_rejected', 'Authentication token expired, already used, or rejected by conductor. Run npm run catalogue:renew and import the renewed file.');
  }
  if (/AppNotFound/.test(name)) {
    return new CatalogueError('app_not_found', 'The video_catalogue app is not installed or not enabled on this conductor.');
  }
  if (/NoSigningCredentialsForCell/.test(name)) {
    return new CatalogueError('signing_missing', 'No signing credentials are installed for the catalogue cell. Import the private local authentication file before connecting.');
  }
  if (/zome_call_unauthorized|BadCapGrant|not authorized/i.test(both)) {
    return new CatalogueError('grant_rejected', 'The conductor rejected the signing grant for this cell (revoked, or issued for another agent). Import the authentication file created for this agent.');
  }
  if (/WebsocketClosedError|ClientClosedWithPendingRequests/.test(name) || /Websocket is not open|client closed with pending/i.test(msg)) {
    return new CatalogueError('connection_closed', 'The App API connection closed unexpectedly. Reconnect; if it repeats, check the conductor log.');
  }
  if (/Request timed out/i.test(msg)) {
    return new CatalogueError('timeout', 'The conductor did not answer in time. Reconnect and retry.');
  }
  if (/Unexpected server response: 4\d\d/.test(msg)) {
    return new CatalogueError('origin_rejected', 'The App API refused this WebSocket origin. The interface must allow ' + CATALOGUE_UI_ORIGIN + '.');
  }
  if (/ConnectionError/.test(name) || /ECONNREFUSED|could not connect/i.test(msg)) {
    return new CatalogueError('unavailable', 'Unable to open the local Holochain App API WebSocket on that port. Either no App interface is listening there, or it does not allow origin ' + CATALOGUE_UI_ORIGIN + ' (browsers do not say which).');
  }
  if (/ribosome_error|internal_error|Guest|validation|zome/i.test(both)) {
    return new CatalogueError('zome_rejected', 'The catalogue zome rejected the call: ' + scrubConductorText(msg));
  }
  return new CatalogueError('unknown', 'Unexpected catalogue error (' + scrubConductorText(name || 'Error') + ').');
}

// Kept for earlier callers/tests.
export const classifyConnectError = classifyCatalogueError;

function sameHash(a, b) {
  return a instanceof Uint8Array && b instanceof Uint8Array &&
    encodeHashToBase64(a) === encodeHashToBase64(b);
}

export async function connectVideoCatalogue({
  port, token, authBundle = /** @type {ReturnType<typeof import('./catalogue-auth.js').parseCatalogueAuthFile> | null} */ (null), connect = AppWebsocket.connect,
  installGrant = installLocalSigningGrant, wsClientOptions = wsClientOptionsForRuntime(),
  verifySigning = true
}) {
  const safePort = parseLocalConductorPort(port);
  const appToken = parseAppAuthToken(token);
  let ws;
  try {
    ws = await connect({
      url: new URL('ws://127.0.0.1:' + safePort),
      token: appToken,
      ...(wsClientOptions ? { wsClientOptions } : {})
    });
  } catch (error) {
    throw classifyCatalogueError(error);
  }
  try {
    const info = await ws.appInfo();
    const { cell_id, agent } = selectVideoCatalogueCell(info);
    if (authBundle) {
      try { installGrant(authBundle, cell_id); }
      catch (e) { throw new CatalogueError('wrong_cell', String(e?.message ?? e)); }
    }
    const connection = {
      app: ws,
      appId: String(info.installed_app_id),
      cell_id,
      agent,
      agentB64: encodeHashToBase64(agent),
      signingVerified: false
    };
    // One signed read proves libsodium WASM, the installed grant and the
    // conductor agree before the UI reports a connection.
    if (verifySigning) {
      const key = await catalogueZomeCall(connection, 'my_agent_key', null);
      if (!sameHash(key, agent)) {
        throw new CatalogueError('wrong_cell', 'The signed my_agent_key call returned a different agent than the authenticated app; refusing to connect.');
      }
      connection.signingVerified = true;
    }
    return connection;
  } catch (error) {
    await safeClose(ws);
    throw classifyCatalogueError(error);
  }
}

// WsClient.close() resolves on the *next* close event, so awaiting it on a
// socket the conductor already closed would hang forever. Bound it.
async function safeClose(ws, ms = 2000) {
  const socket = ws?.client?.socket;
  if (socket && socket.readyState >= 2) return; // CLOSING or CLOSED
  let timer;
  try {
    await Promise.race([
      Promise.resolve().then(() => ws.client.close()),
      new Promise(resolve => { timer = setTimeout(resolve, ms); })
    ]);
  } catch {} finally { clearTimeout(timer); }
}

export function catalogueZomeCall(connection, fn_name, payload) {
  if (!['my_agent_key','my_video_proposals','submit_video_proposal','get_video_proposal','my_reviewer_authority','submit_rights_review','get_rights_reviews'].includes(fn_name)) {
    throw new Error('Unsupported catalogue zome function');
  }
  return Promise.resolve().then(() => connection.app.callZome({
    cell_id: connection.cell_id,
    zome_name: 'video_catalogue',
    fn_name,
    provenance: connection.agent,
    payload
  }, 30000)).catch(error => { throw classifyCatalogueError(error); });
}

export async function closeVideoCatalogue(connection) {
  if (!connection) return;
  await safeClose(connection.app);
}
