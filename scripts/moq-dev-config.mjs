// Shared, dependency-free configuration for the opt-in LOCAL MoQ dev bridge.
// Used by vite.config.ts and scripts/run-moq-dev.mjs so the listening port,
// Host/Origin checks and CSP always agree. LOCAL DEVELOPMENT ONLY.

export const DEFAULT_DEV_PORT = 5173;
export const DEV_HOSTNAME = '127.0.0.1';
// Upstream Rust app-web control surface; the dev server must never collide with it.
export const RUST_SERVICE_PORT = 4480;
const RESERVED_PORTS = new Map([[RUST_SERVICE_PORT, 'the upstream Rust app-web control surface']]);

/** Returns the dev-server port. Unset => 5173. Anything invalid throws. */
export function parseDevPort(value) {
  if (value === undefined) return DEFAULT_DEV_PORT;
  if (typeof value !== 'string' || !/^[0-9]{1,5}$/.test(value)) {
    throw new Error(`Invalid HOLO_MOQ_DEV_PORT ${JSON.stringify(value)}: expected a decimal integer from 1024 to 65535 (default ${DEFAULT_DEV_PORT}).`);
  }
  const port = Number(value);
  if (port < 1024 || port > 65535) {
    throw new Error(`Invalid HOLO_MOQ_DEV_PORT ${JSON.stringify(value)}: must be between 1024 and 65535.`);
  }
  if (RESERVED_PORTS.has(port)) {
    throw new Error(`Invalid HOLO_MOQ_DEV_PORT ${port}: reserved for ${RESERVED_PORTS.get(port)}.`);
  }
  return port;
}

/** Exact Host header and Origin the local bridge accepts for a given port. */
export function devAuthority(port) { return `${DEV_HOSTNAME}:${port}`; }
export function devOrigin(port) { return `http://${devAuthority(port)}`; }

/** Pure policy for plain HTTP requests under /moq-lab/. Same rules as before. */
export function httpRequestAllowed({ method, host, origin }, port) {
  if (host !== devAuthority(port)) return false;
  if (method !== 'GET' && origin !== devOrigin(port)) return false;
  return true;
}

/** Pure policy for WebSocket upgrades: same-origin Host and Origin required. */
export function websocketAllowed({ host, origin }, port) {
  return host === devAuthority(port) && origin === devOrigin(port);
}

/**
 * index.html pins the HMR websocket origin for the default port in its CSP.
 * For another port, swap exactly that one entry (never widen to a wildcard).
 */
export function cspForPort(html, port) {
  if (port === DEFAULT_DEV_PORT) return html;
  return html.replace(`ws://${DEV_HOSTNAME}:${DEFAULT_DEV_PORT}`, `ws://${DEV_HOSTNAME}:${port}`);
}
