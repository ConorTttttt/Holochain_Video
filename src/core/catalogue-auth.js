// Developer-only import of the app-scoped signing grant created by the local
// Admin API helper. A signing grant is sensitive; it is NOT app metadata and
// must never go to the DHT, GitHub, Notion, localStorage or the upload service.
import { encodeHashToBase64, setSigningCredentials } from '@holochain/client';

const SCHEMA = 'holochain-video.local-app-auth.v1';
function fromBase64(value, label) {
  if (typeof value !== 'string' || value.length < 16 || value.length > 512 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error('Invalid '+label);
  try {
    const bytes = Uint8Array.from(atob(value), ch => ch.charCodeAt(0));
    if (!bytes.length) throw Error('empty');
    return bytes;
  } catch { throw new Error('Invalid '+label); }
}
// Holochain 0.7 returns an AppAuthenticationToken as a byte array (number[]).
// The text field accepts its BASE64 representation, not a literal password.
export function parseAppAuthToken(value) {
  let bytes;
  if (Array.isArray(value)) {
    bytes = value;
  } else if (typeof value === 'string') {
    bytes = Array.from(fromBase64(value, 'app authentication token'));
  } else {
    throw new Error('Invalid app authentication token: expected bytes or base64.');
  }
  if (bytes.length < 16 || bytes.length > 256 ||
      !bytes.every(b => Number.isInteger(b) && b >= 0 && b <= 255)) {
    throw new Error('Invalid app authentication token bytes.');
  }
  return [...bytes];
}

export function parseCatalogueAuthFile(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid authentication schema: not a JSON object.');
  }
  if (data.schema !== SCHEMA) throw new Error('Invalid authentication schema: unrecognised or missing schema identifier.');
  if (data.appId !== 'video_catalogue') throw new Error('Invalid authentication schema: appId is not video_catalogue.');
  if (!Number.isInteger(data.port) || data.port < 1024 || data.port > 65535) {
    throw new Error('Invalid authentication schema: App API port is missing or out of range.');
  }
  if (!Array.isArray(data.cellId) || data.cellId.length !== 2 ||
      !data.cellId.every(h => typeof h === 'string' && /^u[A-Za-z0-9_-]{52}$/.test(h))) {
    throw new Error('Invalid authentication schema: cellId must be two base64url Holochain hashes.');
  }
  if (data.token == null) throw new Error('Invalid authentication schema: App API token is missing.');
  const credentials = data.credentials;
  if (!credentials || typeof credentials !== 'object' || !credentials.keyPair) {
    throw new Error('Invalid authentication schema: signing grant is missing.');
  }
  const keyPair = {
    publicKey: fromBase64(credentials.keyPair.publicKey, 'public signing key'),
    privateKey: fromBase64(credentials.keyPair.privateKey, 'private signing key')
  };
  if (keyPair.publicKey.length !== 32 || keyPair.privateKey.length !== 64) {
    throw new Error('Invalid signing key length.');
  }
  const capSecret = fromBase64(credentials.capSecret, 'capability secret');
  if (capSecret.length !== 64) throw new Error('Invalid capability secret length.');
  return {
    port: data.port, token: parseAppAuthToken(data.token),
    cellId: data.cellId,
    credentials: {
      capSecret: capSecret,
      signingKey: fromBase64(credentials.signingKey, 'signing key'),
      keyPair
    }
  };
}

export function installLocalSigningGrant(bundle, cellId, install = setSigningCredentials) {
  if (bundle.cellId[0] !== encodeHashToBase64(cellId[0]) ||
      bundle.cellId[1] !== encodeHashToBase64(cellId[1])) {
    throw new Error('Signing grant is for a different conductor agent/DNA cell.');
  }
  install(cellId, bundle.credentials);
}
