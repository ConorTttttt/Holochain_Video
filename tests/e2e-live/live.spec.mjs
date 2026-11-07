import { test, expect } from '@playwright/test';

const ORIGIN = `http://127.0.0.1:${process.env.HOLO_MOQ_DEV_PORT ?? 5173}`;

// Tests REAL localhost proxy forwarding and Rust-compatible controller behavior
// against a MOCK service; no Holochain conductor, QUIC, audio or AV1 media.
test('MOCK service is discoverable, watch starts with websocket, leave ends it', async ({ page, request }) => {
  await page.addInitScript(() => {
    // Deterministic control-surface test regardless of Chromium's CI GPU/codec.
    // The mock does not send AV1 media.
    window.VideoDecoder = class {
      static async isConfigSupported(){ return {supported:true}; }
      configure(){}
      decode(){}
      close(){}
    };
    window.EncodedVideoChunk = class { constructor(init) {Object.assign(this,init);} };
  });
  const startsBefore = (await (await request.get('http://127.0.0.1:4480/mock/diagnostics')).json()).watchStarts;
  await page.goto('/');
  await page.getByRole('button', { name: /MOQ live lab/i }).click();
  await expect(page.getByRole('heading', { name: 'Holochain MOQ live lab' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'MOCK synthetic session (no video)' })).toBeVisible();
  await page.locator('article.live-session', { hasText: 'MOCK synthetic session' }).getByRole('button', { name: 'Watch via MoQ' }).click();
  await expect(page.getByRole('button', { name: 'Leave live video' })).toBeEnabled();
  await expect.poll(async() => {
    const res = await request.get('http://127.0.0.1:4480/mock/diagnostics');
    return (await res.json()).websocketCount;
  }, { timeout: 10000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Leave live video' }).click();
  await expect.poll(async() => {
    const res = await request.get('http://127.0.0.1:4480/mock/diagnostics');
    return (await res.json()).state;
  }).toBe('ready');
  const diag = await (await request.get('http://127.0.0.1:4480/mock/diagnostics')).json();
  expect(diag.watchStarts - startsBefore).toBe(1);
});

const post = (request, path, headers = {}, data) => request.post(ORIGIN + '/moq-lab/api' + path, {
  headers: { Origin: ORIGIN, ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers }, data });
const diagnostics = async (request) => (await request.get('http://127.0.0.1:4480/mock/diagnostics')).json();
const begin = async (request, session = 'mock-test-session') => {
  const res = await post(request, '/watch', {}, { session_id: session });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.watch.watch_id).toBeTruthy();
  expect(body.watch_token).toHaveLength(64);
  return { watchId: body.watch.watch_id, token: body.watch_token };
};
const bearer = (token) => ({ Authorization: 'Bearer ' + token });

test('forwards trusted requests (incl. Authorization) and rejects cross-origin POST to control surface', async ({ request }) => {
  // Browser-side JS cannot forge the Origin header; Node request API can.
  const { watchId, token } = await begin(request);
  const leave = await post(request, `/watch/${watchId}/stop`, bearer(token));
  expect(leave.status()).toBe(200);
  const forbidden = await request.post(ORIGIN + '/moq-lab/api/watch', {
    headers: { 'Origin': 'http://untrusted.example', 'Content-Type': 'application/json' },
    data: { session_id: 'mock-test-session' }
  });
  expect(forbidden.status()).toBe(403);
});

test('the Rust service authorises the stop: no token, wrong token, unknown watch and the removed unscoped route', async ({ request }) => {
  const { watchId, token } = await begin(request);
  const stopsBefore = (await diagnostics(request)).stopCount;
  expect((await post(request, `/watch/${watchId}/stop`)).status()).toBe(401);
  expect((await post(request, `/watch/${watchId}/stop`, bearer('0'.repeat(64)))).status()).toBe(403);
  expect((await post(request, '/watch/mock-test-session/stop', bearer(token))).status()).toBe(404);   // session id is not a watch id
  expect((await post(request, '/watch/stop', bearer(token))).status()).toBe(410);
  expect((await diagnostics(request)).stopCount, 'refused stops never stop anything').toBe(stopsBefore);
  expect((await diagnostics(request)).state).toBe('watching');
  const ok = await post(request, `/watch/${watchId}/stop`, bearer(token));
  expect(ok.status()).toBe(200);
  // repeat: idempotent 200, no second stop
  const dup = await post(request, `/watch/${watchId}/stop`, bearer(token));
  expect(dup.status()).toBe(200);
  expect((await diagnostics(request)).stopCount).toBe(stopsBefore + 1);
});

test('a late stop for an older watch never ends a newer watch', async ({ request }) => {
  const a = await begin(request);
  expect((await post(request, `/watch/${a.watchId}/stop`, bearer(a.token))).status()).toBe(200);
  const b = await begin(request);
  const stopsBefore = (await diagnostics(request)).stopCount;
  const late = await post(request, `/watch/${a.watchId}/stop`, bearer(a.token));
  expect(late.status()).toBe(200);                                         // replayed, harmless
  expect((await post(request, `/watch/${b.watchId}/stop`, bearer(a.token))).status()).toBe(403);   // credentials do not cross
  expect((await post(request, `/watch/${a.watchId}/stop`, bearer(b.token))).status()).toBe(403);
  const after = await diagnostics(request);
  expect(after.stopCount).toBe(stopsBefore);
  expect(after.state).toBe('watching');
  expect((await post(request, `/watch/${b.watchId}/stop`, bearer(b.token))).status()).toBe(200);
});

test('the bridge keeps no ownership state: a bridge restart cannot orphan the token', async ({ request }) => {
  // Ownership is the service's. The token is only ever held by the page, so a different
  // request path (as after a proxy restart) with the same credentials still works.
  const { watchId, token } = await begin(request);
  const direct = await request.post('http://127.0.0.1:4480/api/watch/' + watchId + '/stop', { headers: bearer(token) });
  expect(direct.status()).toBe(200);
});
