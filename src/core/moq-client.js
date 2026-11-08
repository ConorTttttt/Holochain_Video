// The client intentionally only calls four known routes through the same-origin,
// opt-in development proxy. No user-chosen origin or Holochain admin credentials.
const PREFIX = '/moq-lab/api';
const validSessionId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id);
export const WATCH_TOKEN_HEADER = 'X-Moq-Watch-Token';
export const WATCH_SESSION_HEADER = 'X-Moq-Watch-Session';
async function request(method, route, body, fetchImpl = fetch, { headers = {}, keepalive = false, withResponse = false } = {}) {
  if (!['/state', '/sessions', '/watch', '/watch/stop'].includes(route)) {
    throw new Error('Unknown MoQ API route');
  }
  const response = await fetchImpl(PREFIX + route, {
    method,
    credentials: 'omit',
    cache: 'no-store',
    keepalive,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) {
    let message = response.status + ' ' + response.statusText;
    try { message = (await response.json()).error || message; } catch {}
    const error = new Error('MoQ service: ' + message);
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  return withResponse ? { data, response } : data;
}
export const getMoqState = (f) => request('GET', '/state', null, f);
export const listMoqSessions = (f) => request('GET', '/sessions', null, f);
export function startMoqWatch(sessionId, f) {
  if (!validSessionId(sessionId)) throw new Error('Invalid MoQ session ID');
  return request('POST', '/watch', { session_id: sessionId }, f);
}
/** Starts a watch and returns the service state plus the per-watch stop token the bridge issued. */
export async function beginMoqWatch(sessionId, f) {
  if (!validSessionId(sessionId)) throw new Error('Invalid MoQ session ID');
  const { data, response } = await request('POST', '/watch', { session_id: sessionId }, f, { withResponse: true });
  return { state: data, token: response.headers?.get?.(WATCH_TOKEN_HEADER) ?? null };
}
/**
 * Stops OUR watch. With `{ token, sessionId }` the bridge verifies ownership before the
 * request reaches the Rust service. `keepalive` lets the request outlive a closing page.
 */
export function stopMoqWatch(f, /** @type {{token?: string, sessionId?: string, keepalive?: boolean}} */ { token, sessionId, keepalive = false } = {}) {
  if (sessionId !== undefined && !validSessionId(sessionId)) throw new Error('Invalid MoQ session ID');
  const headers = {};
  if (token) headers[WATCH_TOKEN_HEADER] = token;
  if (sessionId) headers[WATCH_SESSION_HEADER] = sessionId;
  return request('POST', '/watch/stop', undefined, f, { headers, keepalive });
}
export function moqVideoSocketURL(loc = window.location) {
  if (!['127.0.0.1', 'localhost'].includes(loc.hostname)) throw new Error('MoQ development bridge requires a local UI');
  return (loc.protocol === 'https:' ? 'wss:' : 'ws:') +
    '//' + loc.host + '/moq-lab/api/watch/video';
}
