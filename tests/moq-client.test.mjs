import test from 'node:test';
import assert from 'node:assert/strict';
import { getMoqState, listMoqSessions, startMoqWatch, stopMoqWatch, moqVideoSocketURL } from '../src/core/moq-client.js';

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
