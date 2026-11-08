import { test, expect } from '@playwright/test';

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
  await page.goto('/');
  await page.getByRole('button', { name: /MOQ live lab/i }).click();
  await expect(page.getByRole('heading', { name: 'Holochain MOQ live lab' })).toBeVisible();
  await expect(page.getByText('MOCK synthetic session (no video)')).toBeVisible();
  await page.getByRole('button', { name: 'Watch via MoQ' }).click();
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
  expect(diag.watchStarts).toBe(1);
});

test('forwards trusted requests and rejects cross-origin POST to control surface', async ({ request }) => {
  // Browser-side JS cannot forge the Origin header; Node request API can.
  const trusted = await request.post('http://127.0.0.1:5173/moq-lab/api/watch', {
    headers: { 'Origin': 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    data: { session_id: 'mock-test-session' }
  });
  expect(trusted.status()).toBe(200);
  const leave = await request.post('http://127.0.0.1:5173/moq-lab/api/watch/stop', {
    headers: { 'Origin': 'http://127.0.0.1:5173' }
  });
  expect(leave.status()).toBe(200);
  const forbidden = await request.post('http://127.0.0.1:5173/moq-lab/api/watch', {
    headers: { 'Origin': 'http://untrusted.example', 'Content-Type': 'application/json' },
    data: { session_id: 'mock-test-session' }
  });
  expect(forbidden.status()).toBe(403);
});
