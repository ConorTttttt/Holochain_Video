import test from 'node:test';
import assert from 'node:assert/strict';
import { getMoqState, listMoqSessions, beginMoqWatch, stopMoqWatch, moqVideoSocketURL, moqVideoSocketProtocols } from '../src/core/moq-client.js';

const TOKEN = 'a'.repeat(64);
function mock(calls, value = { state: 'ready' }, status = 200) {
  return async (url, opts) => {
    calls.push({ url, ...opts });
    return { ok: status < 400, status, statusText: 'test',
      json: async () => status < 400 ? value : { error: 'not authorised' } };
  };
}
test('uses relative same-origin development API endpoints and omit credentials', async () => {
  const calls = [];
  await getMoqState(mock(calls));
  await listMoqSessions(mock(calls, []));
  await beginMoqWatch('abcd-1234', mock(calls));
  await stopMoqWatch(mock(calls), { watchId: 'w-1', token: TOKEN });
  assert.deepEqual(calls.map(x => x.url), [
    '/moq-lab/api/state', '/moq-lab/api/sessions',
    '/moq-lab/api/watch', '/moq-lab/api/watch/w-1/stop']);
  assert.ok(calls.every(x => x.credentials === 'omit'));
  assert.deepEqual(JSON.parse(calls[2].body), { session_id: 'abcd-1234' });
});
test('rejects malformed or injected session IDs and handles admission failure', async () => {
  await assert.rejects(() => beginMoqWatch('../bad'), /Invalid MoQ/);
  await assert.rejects(() => beginMoqWatch('abc?def'), /Invalid MoQ/);
  await assert.rejects(() => beginMoqWatch('good-id', mock([], null, 403)), /not authorised/);
});
test('video websocket stays on same local app origin', () => {
  assert.equal(moqVideoSocketURL({ protocol: 'http:', hostname: '127.0.0.1', host: '127.0.0.1:5173' }),
    'ws://127.0.0.1:5173/moq-lab/api/watch/video');
  assert.throws(() => moqVideoSocketURL({protocol:'https:',hostname:'attacker.example',host:'attacker.example'}));
});

test('beginMoqWatch returns the Rust-issued id and token, and does not leave the token in the state', async () => {
  const f = async () => ({ ok: true, status: 200, json: async () => ({ state: 'watching', watch: { watch_id: 'w-9', session_id: 's' }, watch_token: TOKEN }) });
  const begun = await beginMoqWatch('sess-1', f);
  assert.equal(begun.watchId, 'w-9');
  assert.equal(begun.token, TOKEN);
  assert.equal('watch_token' in begun.state, false);
});
test('stop is scoped to a watch id and sends the token as a Bearer credential (keepalive supported)', async () => {
  const calls = [];
  await stopMoqWatch(mock(calls), { watchId: 'w-9', token: TOKEN, keepalive: true });
  const stop = calls[0];
  assert.equal(stop.url, '/moq-lab/api/watch/w-9/stop');
  assert.equal(stop.method, 'POST');
  assert.equal(stop.keepalive, true);
  assert.equal(stop.headers.Authorization, 'Bearer ' + TOKEN);
  assert.ok(!stop.body);
  assert.ok(!stop.url.includes(TOKEN), 'the token is never placed in a URL');
  assert.throws(() => stopMoqWatch(mock([]), { watchId: '../x', token: TOKEN }), /Invalid/);
  assert.throws(() => stopMoqWatch(mock([]), { watchId: 'w-9' }), /Invalid/);
  assert.throws(() => stopMoqWatch(mock([])), /Invalid/);
});
test('the owner token rides on state polls and the video socket sub-protocol, never in a URL', async () => {
  const calls = [];
  await getMoqState(mock(calls), { token: TOKEN });
  await getMoqState(mock(calls));
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + TOKEN);
  assert.equal(calls[1].headers.Authorization, undefined);
  assert.deepEqual(moqVideoSocketProtocols(TOKEN), ['moq-watch.v1', 'moq-watch-token.' + TOKEN]);
  assert.throws(() => moqVideoSocketProtocols('bad token'), /Invalid/);
  assert.ok(!moqVideoSocketURL({ protocol: 'http:', hostname: '127.0.0.1', host: '127.0.0.1:5173' }).includes(TOKEN));
});
test('HTTP errors keep their status so callers can distinguish 403 / 404 / 409', async () => {
  for (const status of [401, 403, 404, 409]) {
    await assert.rejects(() => stopMoqWatch(mock([], null, status), { watchId: 'w', token: TOKEN }), (e) => e.status === status);
  }
});
