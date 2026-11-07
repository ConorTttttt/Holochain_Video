import test from 'node:test';
import assert from 'node:assert/strict';
import { getMoqState, listMoqSessions, startMoqWatch, stopMoqWatch, beginMoqWatch, moqVideoSocketURL } from '../src/core/moq-client.js';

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
  await startMoqWatch('abcd-1234', mock(calls));
  await stopMoqWatch(mock(calls));
  assert.deepEqual(calls.map(x => x.url), [
    '/moq-lab/api/state', '/moq-lab/api/sessions',
    '/moq-lab/api/watch', '/moq-lab/api/watch/stop']);
  assert.ok(calls.every(x => x.credentials === 'omit'));
  assert.deepEqual(JSON.parse(calls[2].body), { session_id: 'abcd-1234' });
});
test('rejects malformed or injected session IDs and handles admission failure', async () => {
  assert.throws(() => startMoqWatch('../bad'), /Invalid MoQ/);
  assert.throws(() => startMoqWatch('abc?def'), /Invalid MoQ/);
  await assert.rejects(() => startMoqWatch('good-id', mock([], null, 403)), /not authorised/);
});
test('video websocket stays on same local app origin', () => {
  assert.equal(moqVideoSocketURL({ protocol: 'http:', hostname: '127.0.0.1', host: '127.0.0.1:5173' }),
    'ws://127.0.0.1:5173/moq-lab/api/watch/video');
  assert.throws(() => moqVideoSocketURL({protocol:'https:',hostname:'attacker.example',host:'attacker.example'}));
});

test('beginMoqWatch returns the bridge-issued token; stop sends token+session and supports keepalive', async () => {
  const calls = [];
  const f = async (url, opts) => { calls.push({ url, ...opts });
    return { ok: true, status: 200, headers: { get: h => h.toLowerCase() === 'x-moq-watch-token' ? 'tok-abc' : null }, json: async () => ({ state: 'watching' }) }; };
  const begun = await beginMoqWatch('sess-1', f);
  assert.equal(begun.token, 'tok-abc');
  assert.equal(begun.state.state, 'watching');
  await stopMoqWatch(f, { token: 'tok-abc', sessionId: 'sess-1', keepalive: true });
  const stop = calls.at(-1);
  assert.equal(stop.url, '/moq-lab/api/watch/stop');
  assert.equal(stop.keepalive, true);
  assert.equal(stop.headers['X-Moq-Watch-Token'], 'tok-abc');
  assert.equal(stop.headers['X-Moq-Watch-Session'], 'sess-1');
  assert.ok(!('body' in stop) || stop.body === undefined);
  assert.throws(() => stopMoqWatch(f, { token: 't', sessionId: '../x' }), /Invalid/);
});
test('HTTP errors keep their status so callers can distinguish conflicts', async () => {
  await assert.rejects(() => stopMoqWatch(mock([], null, 409)), (e) => e.status === 409);
});
