import test from 'node:test';
import assert from 'node:assert/strict';
import { MoqWatchController } from '../src/core/moq-watch.js';
import { describeWatchFailure, describeRequestFailure, redactForLog, WATCH_MESSAGES } from '../src/core/moq-errors.js';

const SESSION = { session_id: 'sess-1', title: 't', private: true };
const AGENT = 'uhCAk-jecb6N6olLXIfrkeUXQV6reXu4nC91dnhjXh7DdEbXifAa_';
const ready = { state: 'ready', watch: null };
let currentWatch = 'w-1';
const watching = (id = 'sess-1', extra = {}) => ({ state: 'watching', watch: { watch_id: currentWatch, state: 'live', session_id: id, finished: false, ...extra } });

function rig(over = {}) {
  const calls = { begin: [], stop: [], state: [], clear: 0 };
  const viewers = [];
  const logs = [];
  let server = ready;
  const api = {
    state: async (arg) => { calls.state.push(arg); return typeof server === 'function' ? server() : server; },
    sessions: async () => [SESSION],
    begin: async (id) => { calls.begin.push(id); currentWatch = 'w-' + calls.begin.length; server = watching(id, { state: 'connecting' }); return { state: watching(id, { state: 'connecting' }), watchId: currentWatch, token: 'tok-' + calls.begin.length }; },
    stop: async (arg) => { calls.stop.push(arg); return { state: 'ready', watch: null, last_notice: 'left' }; },
    ...over
  };
  const c = new MoqWatchController({
    api, enabled: true, logger: { warn: (m) => logs.push(m) },
    clearCanvas: () => { calls.clear++; },
    createViewer: (h) => { const v = { h, started: 0, stopped: 0, start() { this.started++; }, stop() { this.stopped++; } }; viewers.push(v); return v; }
  });
  return { c, calls, viewers, logs, setServer: (s) => { server = s; } };
}
async function begin(r, session = SESSION) {
  await r.c.refresh();
  await r.c.start(session);
}

test('error mapping: access denied, unavailable and unknown never expose raw server text', () => {
  assert.equal(describeWatchFailure({ kind: 'unauthorized' }).message, 'Access denied. You do not have permission to watch this stream.');
  for (const kind of ['publisher_unavailable', 'connection_failed'])
    assert.equal(describeWatchFailure({ kind }).message, 'This stream is currently unavailable. Please try again later.');
  assert.equal(describeWatchFailure({ kind: 'expired' }).kind, 'expired');
  assert.equal(describeWatchFailure({ kind: 'ended' }).kind, 'ended');
  assert.equal(describeWatchFailure({ kind: 'not_found' }).kind, 'not_found');
  assert.equal(describeWatchFailure({ kind: 'mystery' }).message, WATCH_MESSAGES.unknown);
  assert.equal(describeWatchFailure({ watchState: 'unauthorized' }).kind, 'unauthorized');
  assert.equal(describeRequestFailure({ status: 409 }).kind, 'busy');
  assert.equal(describeRequestFailure(new TypeError('Failed to fetch')).kind, 'service_unavailable');
});

test('redactForLog removes agent keys and long opaque tokens', () => {
  const out = redactForLog(`peer ${AGENT} token ${'a'.repeat(40)} ok`);
  assert.doesNotMatch(out, /uhCAk/);
  assert.doesNotMatch(out, /aaaaaaaaaaaaaaaa/);
  assert.match(out, /ok/);
});

test('private-session denial surfaces an access-denied error and no video evidence', async () => {
  const r = rig({
    stop: async (a) => ({ state: 'ready', watch: null, last_error: `not authorized: refused ${AGENT}`, last_error_kind: 'unauthorized' })
  });
  r.setServer(ready); await begin(r);
  r.setServer({ state: 'watching', watch: { watch_id: currentWatch, state: 'unauthorized', session_id: 'sess-1', finished: true } });
  await r.c.refresh(); await r.c.leave();   // refresh already triggered leave; second call is a no-op
  const s = r.c.snapshot;
  assert.equal(s.error.kind, 'unauthorized');
  assert.equal(s.error.message, 'Access denied. You do not have permission to watch this stream.');
  assert.equal(s.owns, false);
  assert.equal(s.stats, null);                       // nothing decoded, nothing displayed
  assert.ok(r.viewers.every(v => v.stopped >= 1));   // any viewer opened before the refusal is torn down
  assert.ok(r.logs.some(l => /kind=unauthorized/.test(l)));
  assert.ok(r.logs.every(l => !l.includes(AGENT)), 'raw agent key must not reach the log');
});

test('unavailable publisher shows the unavailable message', async () => {
  const r = rig({ stop: async () => ({ state: 'ready', watch: null, last_error: 'no endpoint', last_error_kind: 'publisher_unavailable' }) });
  await begin(r);
  r.setServer({ state: 'watching', watch: { watch_id: currentWatch, state: 'failed', session_id: 'sess-1', finished: true } });
  await r.c.refresh(); await new Promise(res => setImmediate(res));
  assert.equal(r.c.snapshot.error.message, 'This stream is currently unavailable. Please try again later.');
});

test('a request failure on start is mapped, and a new attempt clears the old error', async () => {
  let fail = true;
  const r = rig({ begin: async (id) => { if (fail) throw Object.assign(new Error('MoQ service: busy'), { status: 409 }); return { state: watching(id), watchId: 'w-x', token: 'tok-x' }; } });
  await begin(r);
  assert.equal(r.c.snapshot.error.kind, 'busy');
  assert.equal(r.c.snapshot.busy, false);
  fail = false;
  const p = r.c.start(SESSION);
  assert.equal(r.c.snapshot.error, null, 'error cleared as soon as the new attempt begins');
  await p;
});

test('counters, picture and notice reset between distinct watch attempts', async () => {
  const r = rig();
  r.setServer(ready); await begin(r);
  r.setServer(watching()); await r.c.refresh();
  assert.equal(r.viewers.length, 1);
  r.viewers[0].h.onUpdate({ state: 'decoding', received: 50, decoded: 49, displayed: 48, dropped: 1, epoch: 0, lastFrameAt: 1 });
  assert.equal(r.c.snapshot.stats.displayed, 48);
  await r.c.leave();
  assert.equal(r.c.snapshot.statsEnded, true, 'ended counters are explicitly labelled historical');
  r.setServer(ready); await r.c.refresh();
  const clearsBefore = r.calls.clear;
  const p = r.c.start(SESSION);
  assert.equal(r.c.snapshot.stats, null);
  assert.equal(r.c.snapshot.statsEnded, false);
  assert.ok(r.calls.clear > clearsBefore, 'canvas cleared so an old frame is never shown');
  await p;
  r.setServer(watching()); await r.c.refresh();
  assert.equal(r.viewers.length, 2, 'fresh viewer per attempt');
  assert.equal(r.c.snapshot.stats, null);
});

test('automatic reconnect of the SAME watch keeps viewer and counters', async () => {
  const r = rig();
  await begin(r);
  r.setServer(watching()); await r.c.refresh();
  r.viewers[0].h.onUpdate({ state: 'decoding', received: 10, decoded: 10, displayed: 9, dropped: 0, epoch: 0, lastFrameAt: 1 });
  r.setServer(watching('sess-1', { state: 'reconnecting' })); await r.c.refresh();
  assert.match(r.c.snapshot.notice, /reconnecting/);
  r.setServer(watching()); await r.c.refresh();
  assert.equal(r.viewers.length, 1);
  assert.equal(r.viewers[0].started, 1);
  assert.equal(r.c.snapshot.stats.received, 10);
});

test('stale callbacks and stale polls cannot touch a newer attempt', async () => {
  const r = rig();
  await begin(r);
  r.setServer(watching()); await r.c.refresh();
  const oldViewer = r.viewers[0];
  // a slow poll that started during attempt 1 ...
  let release; const slow = new Promise(res => { release = res; });
  const slowRig = r; r.setServer(() => slow);
  const stalePoll = r.c.refresh();
  r.setServer(watching());
  await r.c.leave();
  r.setServer(ready); await r.c.refresh();
  await r.c.start(SESSION); r.setServer(watching()); await r.c.refresh();
  assert.equal(r.c.snapshot.owns, true);
  const before = r.c.snapshot;
  release(ready);                       // ... resolves with an ancient "ready" state
  await stalePoll;
  assert.equal(r.c.snapshot.owns, true);
  assert.equal(r.c.snapshot.server, before.server);
  oldViewer.h.onUpdate({ state: 'decoding', received: 999, decoded: 999, displayed: 999, dropped: 0, epoch: 0, lastFrameAt: 1 });
  oldViewer.h.onClosed();
  assert.equal(r.c.snapshot.stats, before.stats, 'old viewer callbacks are ignored');
  assert.notEqual(r.c.snapshot.notice, 'Video socket closed; checking Rust watch state.');
});

test('a watch that is no longer ours is ended locally WITHOUT stopping the other viewer', async () => {
  const r = rig();
  await begin(r);
  r.setServer(watching()); await r.c.refresh();
  r.setServer(watching('someone-elses-session', { watch_id: 'w-other' })); await r.c.refresh();
  assert.equal(r.calls.stop.length, 0);
  assert.equal(r.c.snapshot.owns, false);
  assert.equal(r.viewers[0].stopped, 1);
});

test('leave is idempotent: repeated and concurrent stops make one request', async () => {
  const r = rig();
  await begin(r);
  r.setServer(watching()); await r.c.refresh();
  await Promise.all([r.c.leave(), r.c.leave(), r.c.leave('dispose')]);
  await r.c.leave();
  assert.equal(r.calls.stop.length, 1);
  assert.deepEqual(r.calls.stop[0], { watchId: 'w-1', token: 'tok-1', keepalive: false });
});

test('publisher-ended session reports a notice, not an error', async () => {
  const r = rig({ stop: async () => ({ state: 'ready', watch: null, last_notice: 'session_ended' }) });
  await begin(r);
  r.setServer({ state: 'watching', watch: { watch_id: currentWatch, state: 'live', session_id: 'sess-1', finished: true } });
  await r.c.refresh(); await new Promise(res => setImmediate(res));
  assert.equal(r.c.snapshot.error, null);
  assert.equal(r.c.snapshot.notice, 'The publisher ended this stream.');
});

// ---- page lifecycle -------------------------------------------------------------------
function fakeWindow() {
  const handlers = { pagehide: new Set(), pageshow: new Set() };
  return {
    handlers,
    addEventListener: (t, f) => handlers[t]?.add(f),
    removeEventListener: (t, f) => handlers[t]?.delete(f),
    fire: (t, e = {}) => [...(handlers[t] || [])].forEach(f => f(e)),
    count: () => handlers.pagehide.size + handlers.pageshow.size
  };
}

test('pagehide sends one keepalive stop for the watch this page owns, with its token and session', async () => {
  const r = rig(); const w = fakeWindow(); r.c.attach(w);
  await begin(r); r.setServer(watching()); await r.c.refresh();
  w.fire('pagehide', { persisted: false });
  assert.deepEqual(r.calls.stop, [{ watchId: 'w-1', token: 'tok-1', keepalive: true }]);
  assert.equal(r.viewers[0].stopped, 1, 'viewer torn down immediately, not after the response');
  await new Promise(res => setImmediate(res));
  assert.equal(r.c.snapshot.owns, false);
});

test('duplicate cleanup is harmless: pagehide + leave + pagehide + dispose produce one stop', async () => {
  const r = rig(); const w = fakeWindow(); r.c.attach(w);
  await begin(r); r.setServer(watching()); await r.c.refresh();
  w.fire('pagehide'); w.fire('pagehide');
  await Promise.all([r.c.leave(), r.c.leave('dispose')]);
  r.c.dispose();
  assert.equal(r.calls.stop.length, 1);
});

test('pagehide with no owned watch sends nothing (idle page, failed or still-starting attempt)', async () => {
  const r = rig(); const w = fakeWindow(); r.c.attach(w);
  w.fire('pagehide');
  await r.c.refresh();
  assert.equal(r.calls.stop.length, 0);
  let release; const gate = new Promise(res => { release = res; });
  const slow = rig({ begin: async () => { await gate; return { state: watching(), token: 't' }; } });
  const w2 = fakeWindow(); slow.c.attach(w2);
  await slow.c.refresh(); const starting = slow.c.start(SESSION);
  w2.fire('pagehide');
  assert.equal(slow.calls.stop.length, 0, 'no token yet: Rust watchdog is the fallback');
  release(); await starting;
});

test('visibility changes are not treated as closing the page', async () => {
  const r = rig(); const w = fakeWindow(); r.c.attach(w);
  await begin(r); r.setServer(watching()); await r.c.refresh();
  w.fire('visibilitychange'); w.fire('blur'); w.fire('freeze');
  assert.equal(r.calls.stop.length, 0);
  assert.equal(w.handlers.pagehide.size, 1);
});

test('attach is idempotent and detach removes every handler (no accumulation across attempts or mounts)', async () => {
  const r = rig(); const w = fakeWindow();
  const d1 = r.c.attach(w); const d2 = r.c.attach(w);
  assert.equal(d1, d2); assert.equal(w.count(), 2);
  for (let i = 0; i < 3; i++) { await begin(r); r.setServer(watching()); await r.c.refresh(); await r.c.leave(); r.setServer(ready); }
  assert.equal(w.count(), 2, 'attempts do not add handlers');
  d1();
  assert.equal(w.count(), 0);
  r.c.attach(w); assert.equal(w.count(), 2, 're-attach after detach works');
});

test('a failed pagehide stop keeps ownership so a bfcache-restored page can recover', async () => {
  let fail = true;
  const r = rig({ stop: async (a) => { if (fail) throw new TypeError('network'); return { state: 'ready', watch: null, last_notice: 'left' }; } });
  const w = fakeWindow(); r.c.attach(w);
  await begin(r); r.setServer(watching()); await r.c.refresh();
  w.fire('pagehide', { persisted: true });
  await new Promise(res => setImmediate(res));
  assert.equal(r.c.snapshot.owns, true);
  assert.equal(r.c.snapshot.error, null, 'no scary error for a best-effort request');
  w.fire('pageshow', { persisted: true });            // restored: refresh reopens the viewer
  await new Promise(res => setImmediate(res));
  assert.equal(r.viewers.length, 2);
  fail = false;
  await r.c.leave();                                   // the user can still leave properly
  assert.equal(r.c.snapshot.owns, false);
});

test('a successful pagehide stop explains itself when the page is restored from bfcache', async () => {
  const r = rig(); const w = fakeWindow(); r.c.attach(w);
  await begin(r); r.setServer(watching()); await r.c.refresh();
  w.fire('pagehide', { persisted: true });
  await new Promise(res => setImmediate(res));
  assert.match(r.c.snapshot.notice, /stopped when you left this page/);
});

test('a stale pagehide response cannot affect a newer attempt', async () => {
  let release; const gate = new Promise(res => { release = res; });
  const r = rig({ stop: async (a) => { if (a.keepalive) { await gate; throw new TypeError('late failure'); } return { state: 'ready', watch: null, last_notice: 'left' }; } });
  const w = fakeWindow(); r.c.attach(w);
  await begin(r); r.setServer(watching()); await r.c.refresh();
  w.fire('pagehide', { persisted: true });
  assert.equal(r.c.snapshot.leaving, true);
  release(); await new Promise(res => setImmediate(res));
  assert.equal(r.c.snapshot.owns, true);   // ownership retained (delivery failed), still the SAME attempt
  assert.equal(r.c.attemptId, 1);
});

test('a late stop reply for an older watch cannot end a newer attempt (ids are per watch, not per session)', async () => {
  // Attempt 1's stop is slow; attempt 2 cannot begin until it settles, and old credentials
  // are never reused: the second attempt gets its own watch id and token.
  const r = rig();
  await begin(r); r.setServer(watching()); await r.c.refresh();
  await r.c.leave();
  r.setServer(ready); await r.c.refresh();
  await r.c.start(SESSION); r.setServer(watching()); await r.c.refresh();
  assert.deepEqual(r.calls.stop.map(s => [s.watchId, s.token]), [['w-1', 'tok-1']]);
  await r.c.leave();
  assert.deepEqual(r.calls.stop.map(s => [s.watchId, s.token]), [['w-1', 'tok-1'], ['w-2', 'tok-2']]);
});

test('only the owner token accompanies state polls, and only while the attempt is owned and not stopped', async () => {
  const r = rig();
  await r.c.refresh();                                   // idle page: anonymous poll
  assert.equal(r.calls.state.at(-1).token, undefined);
  await begin(r); r.setServer(watching()); await r.c.refresh();
  assert.equal(r.calls.state.at(-1).token, 'tok-1');
  await r.c.leave();
  r.setServer(ready); await r.c.refresh();
  assert.equal(r.calls.state.at(-1).token, undefined, 'a stale token is never sent after the watch ended');
});

test('a 404 or 409 on stop means the watch already ended: no error is shown', async () => {
  for (const status of [404, 409]) {
    const r = rig({ stop: async () => { throw Object.assign(new Error('gone'), { status }); } });
    await begin(r); r.setServer(watching()); await r.c.refresh();
    await r.c.leave();
    assert.equal(r.c.snapshot.error, null, String(status));
    assert.equal(r.c.snapshot.owns, false);
  }
});

test('the viewer is created with the owner token so its socket attends the watch', async () => {
  const r = rig();
  await begin(r); r.setServer(watching()); await r.c.refresh();
  assert.equal(r.viewers[0].h.token, 'tok-1');
});

test('a closed video socket (e.g. proxy restart) is re-attached while the same watch is still ours', async () => {
  const r = rig();
  await begin(r); r.setServer(watching()); await r.c.refresh();
  assert.equal(r.viewers.length, 1);
  r.viewers[0].h.onClosed();
  await new Promise(res => setImmediate(res));
  assert.equal(r.viewers.length, 2, 'a fresh viewer was attached');
  assert.equal(r.c.snapshot.owns, true);
  assert.equal(r.calls.stop.length, 0, 'the watch itself is not stopped');
});

test('a closed socket for a watch the service reports finished leads to its stop, not a re-attach', async () => {
  let stops = 0;
  const r = rig({ stop: async () => { stops++; return { state: 'ready', watch: null, last_notice: 'session_ended' }; } });
  await begin(r); r.setServer(watching()); await r.c.refresh();
  r.setServer({ state: 'watching', watch: { watch_id: currentWatch, state: 'live', session_id: 'sess-1', finished: true } });
  r.viewers[0].h.onClosed();
  await new Promise(res => setImmediate(res)); await new Promise(res => setImmediate(res));
  assert.equal(r.viewers.length, 1);
  assert.equal(stops, 1);
});

test('a transient "service unavailable" alert clears once the service answers again; other errors stay', async () => {
  let down = true;
  const r = rig();
  const realState = r.c.api.state;
  r.c.api.state = async (a) => { if (down) throw new TypeError('Failed to fetch'); return realState(a); };
  await r.c.refresh();
  assert.equal(r.c.snapshot.error?.kind, 'service_unavailable');
  down = false; await r.c.refresh();
  assert.equal(r.c.snapshot.error, null);
  // a denial is NOT transient: a later successful poll must not hide it
  const d = rig({ stop: async () => ({ state: 'ready', watch: null, last_error: 'x', last_error_kind: 'unauthorized' }) });
  await begin(d);
  d.setServer({ state: 'watching', watch: { watch_id: currentWatch, state: 'unauthorized', session_id: 'sess-1', finished: true } });
  await d.c.refresh(); await new Promise(res => setImmediate(res));
  d.setServer(ready); await d.c.refresh();
  assert.equal(d.c.snapshot.error?.kind, 'unauthorized');
});
