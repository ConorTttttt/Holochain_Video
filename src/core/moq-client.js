// The client intentionally only calls four known routes through the same-origin,
// opt-in development proxy. No user-chosen origin or Holochain admin credentials.
const PREFIX = '/moq-lab/api';
async function request(method, route, body, fetchImpl = fetch) {
  if (!['/state', '/sessions', '/watch', '/watch/stop'].includes(route)) {
    throw new Error('Unknown MoQ API route');
  }
  const response = await fetchImpl(PREFIX + route, {
    method,
    credentials: 'omit',
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : {},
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
export const getMoqState = (f) => request('GET', '/state', null, f);
export const listMoqSessions = (f) => request('GET', '/sessions', null, f);
export function startMoqWatch(sessionId, f) {
  if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/.test(sessionId)) {
    throw new Error('Invalid MoQ session ID');
  }
  return request('POST', '/watch', { session_id: sessionId }, f);
}
export const stopMoqWatch = (f) => request('POST', '/watch/stop', undefined, f);
export function moqVideoSocketURL(loc = window.location) {
  if (!['127.0.0.1', 'localhost'].includes(loc.hostname)) throw new Error('MoQ development bridge requires a local UI');
  return (loc.protocol === 'https:' ? 'wss:' : 'ws:') +
    '//' + loc.host + '/moq-lab/api/watch/video';
}
