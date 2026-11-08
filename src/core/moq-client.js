// The client intentionally only calls a few known routes through the same-origin,
// opt-in development proxy. No user-chosen origin or Holochain admin credentials.
//
// Watch ownership lives in the Rust service (holochain-moq app-web "Watch ownership"):
// POST /watch returns `watch.watch_id` and, once, `watch_token`. The token is kept in memory
// by the page that started the watch; it authorises the scoped stop, and presenting it on
// state polls / the video socket is what counts as attending the watch.
const PREFIX = '/moq-lab/api';
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id);
const validToken = (t) => typeof t === 'string' && /^[a-zA-Z0-9_-]{16,256}$/.test(t);
export const WS_PROTOCOL = 'moq-watch.v1';
export const WS_TOKEN_PREFIX = 'moq-watch-token.';

const STOP_ROUTE = /^\/watch\/[a-zA-Z0-9_-]{1,256}\/stop$/;
async function request(method, route, body, fetchImpl = fetch, { headers = {}, keepalive = false } = {}) {
  if (!['/state', '/sessions', '/watch'].includes(route) && !STOP_ROUTE.test(route)) {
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
  return response.json();
}
const bearer = (token) => (token ? { Authorization: 'Bearer ' + token } : {});

/** `token` (optional): the owner's watch token, so this poll counts as attending the watch. */
export const getMoqState = (f, { token } = {}) => {
  if (token !== undefined && !validToken(token)) throw new Error('Invalid MoQ watch token');
  return request('GET', '/state', null, f, { headers: bearer(token) });
};
export const listMoqSessions = (f) => request('GET', '/sessions', null, f);

/** Starts a watch and returns the service state plus this watch's id and secret token. */
export async function beginMoqWatch(sessionId, f) {
  if (!validId(sessionId)) throw new Error('Invalid MoQ session ID');
  const state = await request('POST', '/watch', { session_id: sessionId }, f);
  const watchId = state?.watch?.watch_id ?? null;
  const token = state?.watch_token ?? null;
  // The token is a secret for this page only: do not leave it in the state object callers keep.
  if (state && 'watch_token' in state) delete state.watch_token;
  return { state, watchId, token };
}
/**
 * Stops OUR watch: POST /watch/{watchId}/stop with the watch token. The service refuses
 * (401/403/404) anything else, and answers a repeat or late stop idempotently, so this is safe
 * to retry. `keepalive` lets the request outlive a closing page.
 */
export function stopMoqWatch(f, /** @type {{watchId?: string, token?: string, keepalive?: boolean}} */ { watchId, token, keepalive = false } = {}) {
  if (!validId(watchId)) throw new Error('Invalid MoQ watch ID');
  if (!validToken(token)) throw new Error('Invalid MoQ watch token');
  return request('POST', `/watch/${watchId}/stop`, undefined, f, { headers: bearer(token), keepalive });
}
export function moqVideoSocketURL(loc = window.location) {
  if (!['127.0.0.1', 'localhost'].includes(loc.hostname)) throw new Error('MoQ development bridge requires a local UI');
  return (loc.protocol === 'https:' ? 'wss:' : 'ws:') +
    '//' + loc.host + '/moq-lab/api/watch/video';
}
/** Sub-protocols that carry the watch token on the video socket (never in the URL). */
export const moqVideoSocketProtocols = (token) => {
  if (!validToken(token)) throw new Error('Invalid MoQ watch token');
  return [WS_PROTOCOL, WS_TOKEN_PREFIX + token];
};
