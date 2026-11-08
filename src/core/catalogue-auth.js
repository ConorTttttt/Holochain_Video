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
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      data.schema !== SCHEMA || data.appId !== 'video_catalogue' ||
      !Number.isInteger(data.port) || data.port < 1024 || data.port > 65535 ||
      !Array.isArray(data.cellId) || data.cellId.length !== 2 ||
      data.token == null) {
    throw new Error('Not a local Holochain Video catalogue authentication file.');
  }
  const credentials = data.credentials;
  if (!credentials || typeof credentials !== 'object' || !credentials.keyPair) {
    throw new Error('Signing grant is missing.');
  }
  const keyPair = {
    publicKey: fromBase64(credentials.keyPair.publicKey, 'public signing key'),
    privateKey: fromBase64(credentials.keyPair.privateKey, 'private signing key')
  };
  if (keyPair.publicKey.length !== 32 || keyPair.privateKey.length !== 64) {
    throw new Error('Unexpected signing key pair lengths.');
  }
  return {
    port: data.port, token: parseAppAuthToken(data.token),
    cellId: data.cellId,
    credentials: {
      capSecret: fromBase64(credentials.capSecret, 'capability secret'),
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
