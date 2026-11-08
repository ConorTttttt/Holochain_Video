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

test('forwards trusted requests and rejects cross-origin POST to control surface', async ({ request }) => {
  // Browser-side JS cannot forge the Origin header; Node request API can.
  const trusted = await post(request, '/watch', {}, { session_id: 'mock-test-session' });
  expect(trusted.status()).toBe(200);
  const token = trusted.headers()['x-moq-watch-token'];
  expect(token).toBeTruthy();
  const leave = await post(request, '/watch/stop', { 'X-Moq-Watch-Token': token, 'X-Moq-Watch-Session': 'mock-test-session' });
  expect(leave.status()).toBe(200);
  const forbidden = await request.post(ORIGIN + '/moq-lab/api/watch', {
    headers: { 'Origin': 'http://untrusted.example', 'Content-Type': 'application/json' },
    data: { session_id: 'mock-test-session' }
  });
  expect(forbidden.status()).toBe(403);
});

test('stop is authorised server-side: no token, wrong token, wrong session and other viewers are refused', async ({ request }) => {
  const started = await post(request, '/watch', {}, { session_id: 'mock-test-session' });
  const token = started.headers()['x-moq-watch-token'];
  const stopsBefore = (await diagnostics(request)).stopCount;
  expect((await post(request, '/watch/stop')).status()).toBe(403);
  expect((await post(request, '/watch/stop', { 'X-Moq-Watch-Token': 'wrong', 'X-Moq-Watch-Session': 'mock-test-session' })).status()).toBe(403);
  expect((await post(request, '/watch/stop', { 'X-Moq-Watch-Token': token, 'X-Moq-Watch-Session': 'mock-private-session' })).status()).toBe(403);
  expect((await post(request, '/watch/stop', { 'X-Moq-Watch-Token': token })).status()).toBe(403);
  expect((await diagnostics(request)).stopCount, 'refused stops never reach the service').toBe(stopsBefore);
  expect((await diagnostics(request)).state).toBe('watching');
  const ok = await post(request, '/watch/stop', { 'X-Moq-Watch-Token': token, 'X-Moq-Watch-Session': 'mock-test-session' });
  expect(ok.status()).toBe(200);
  // duplicate stop (e.g. pagehide racing Leave) is a benign 409, not a failure that reaches Rust
  const dup = await post(request, '/watch/stop', { 'X-Moq-Watch-Token': token, 'X-Moq-Watch-Session': 'mock-test-session' });
  expect(dup.status()).toBe(409);
  expect((await diagnostics(request)).stopCount).toBe(stopsBefore + 1);
});

test("a stale token cannot stop another viewer's watch", async ({ request }) => {
  const a = await post(request, '/watch', {}, { session_id: 'mock-test-session' });
  const tokenA = a.headers()['x-moq-watch-token'];
  // Someone else (not through this bridge) takes over the service after A's watch ended.
  await request.post('http://127.0.0.1:4480/api/watch/stop');
  const other = await request.post('http://127.0.0.1:4480/api/watch', { data: { session_id: 'mock-offline-session' } });
  expect(other.status()).toBe(200);
  const stopsBefore = (await diagnostics(request)).stopCount;
  const stale = await post(request, '/watch/stop', { 'X-Moq-Watch-Token': tokenA, 'X-Moq-Watch-Session': 'mock-test-session' });
  expect(stale.status()).toBe(409);
  const after = await diagnostics(request);
  expect(after.stopCount).toBe(stopsBefore);
  expect(after.watchSession).toBe('mock-offline-session');
  await request.post('http://127.0.0.1:4480/api/watch/stop');   // tidy the other viewer's watch
});
