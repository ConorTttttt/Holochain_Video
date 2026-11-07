import test from 'node:test';
import assert from 'node:assert/strict';
import { WatchOwnership } from '../scripts/moq-watch-ownership.mjs';

let n = 0;
const make = () => new WatchOwnership(() => 'token-' + (++n) + '-' + 'x'.repeat(30));
async function started(o, sessionId) {
  const token = o.issue(Promise.resolve(sessionId));
  await o.settle(token, false);
  return token;
}

test('the starting page may stop its own active watch exactly once', async () => {
  const o = make(); const token = await started(o, 'S1');
  const v = await o.authorizeStop({ token, sessionId: 'S1' }, 'S1');
  assert.equal(v.ok, true);
  // concurrent duplicate while the first is in flight
  const dup = await o.authorizeStop({ token, sessionId: 'S1' }, 'S1');
  assert.deepEqual([dup.ok, dup.status], [false, 409]);
  o.finishStop(token, true);
  const late = await o.authorizeStop({ token, sessionId: 'S1' }, null);
  assert.deepEqual([late.ok, late.status], [false, 409], 'a repeated stop after success is benign, not a 403');
});

test('missing, wrong or guessed tokens are refused before reaching the Rust service', async () => {
  const o = make(); const token = await started(o, 'S1');
  for (const bad of [{}, { token }, { sessionId: 'S1' }, { token: 'nope', sessionId: 'S1' }, { token: token.slice(0, -1), sessionId: 'S1' }, { token: '', sessionId: '' }]) {
    const v = await o.authorizeStop(bad, 'S1');
    assert.deepEqual([v.ok, v.status], [false, 403], JSON.stringify(bad));
  }
});

test("a token cannot stop a different session, nor another viewer's watch", async () => {
  const o = make(); const token = await started(o, 'S1');
  assert.equal((await o.authorizeStop({ token, sessionId: 'S2' }, 'S1')).status, 403);
  // Rust is now running a watch somebody else started
  const v = await o.authorizeStop({ token, sessionId: 'S1' }, 'OTHER');
  assert.deepEqual([v.ok, v.status], [false, 409]);
  // and nothing the stale page holds can stop it afterwards
  assert.equal((await o.authorizeStop({ token, sessionId: 'S1' }, 'OTHER')).ok, false);
});

test('a new watch supersedes the previous owner (stale-session race)', async () => {
  const o = make();
  const t1 = await started(o, 'S1');
  const t2 = await started(o, 'S2');
  const stale = await o.authorizeStop({ token: t1, sessionId: 'S1' }, 'S2');
  assert.equal(stale.ok, false, 'an old token cannot stop the newer watch');
  assert.equal((await o.authorizeStop({ token: t2, sessionId: 'S2' }, 'S2')).ok, true);
});

test('a failed start never produces a usable token', async () => {
  const o = make();
  const token = o.issue(Promise.resolve('S1'));
  await o.settle(token, true);
  assert.equal((await o.authorizeStop({ token, sessionId: 'S1' }, 'S1')).status, 403);
});

test('a stop that races the start commit waits for it instead of guessing', async () => {
  const o = make();
  let resolveSession; const token = o.issue(new Promise(r => { resolveSession = r; }));
  const pending = o.authorizeStop({ token, sessionId: 'S9' }, 'S9');
  resolveSession('S9');
  assert.equal((await pending).ok, true);
});

test('a failed forward allows a retry', async () => {
  const o = make(); const token = await started(o, 'S1');
  assert.equal((await o.authorizeStop({ token, sessionId: 'S1' }, 'S1')).ok, true);
  o.finishStop(token, false);
  assert.equal((await o.authorizeStop({ token, sessionId: 'S1' }, 'S1')).ok, true);
});
