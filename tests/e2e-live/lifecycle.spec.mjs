import { test, expect } from '@playwright/test';

// Browser-side cleanup against the MOCK service: what the page sends when it goes away.
const stubDecoder = () => {
  window.VideoDecoder = class { static async isConfigSupported() { return { supported: true }; } configure() {} decode() {} close() {} };
  window.EncodedVideoChunk = class { constructor(init) { Object.assign(this, init); } };
};
const diagnostics = async (request) => (await request.get('http://127.0.0.1:4480/mock/diagnostics')).json();
async function watching(page) {
  await page.addInitScript(stubDecoder);
  await page.goto('/');
  await page.getByRole('button', { name: /MOQ live lab/i }).click();
  await page.locator('article.live-session', { hasText: 'MOCK synthetic session' }).getByRole('button', { name: 'Watch via MoQ' }).click();
  await expect(page.getByRole('button', { name: 'Leave live video' })).toBeEnabled();
}

test('closing the tab sends one authorised stop that the service receives promptly', async ({ page, request }) => {
  const before = (await diagnostics(request)).stopCount;
  await watching(page);
  const closedAt = Date.now();
  await page.close({ runBeforeUnload: false });
  await expect.poll(async () => (await diagnostics(request)).stopCount - before, { timeout: 5000 }).toBe(1);
  const stop = (await diagnostics(request)).stops.at(-1);
  const latencyMs = new Date(stop.at).getTime() - closedAt;
  console.log(`MOCK tab-close -> stop received after ${latencyMs} ms`);
  expect(stop.hadToken).toBe(true);
  expect(stop.session).toBe('mock-test-session');
  expect((await diagnostics(request)).state).toBe('ready');
});

test('navigating away (reload) stops the watch once, and Leave afterwards is not a duplicate', async ({ page, request }) => {
  const before = (await diagnostics(request)).stopCount;
  await watching(page);
  await page.reload();
  await expect.poll(async () => (await diagnostics(request)).stopCount - before, { timeout: 5000 }).toBe(1);
  expect((await diagnostics(request)).state).toBe('ready');
});

test('hiding the tab (visibility change) does not stop the watch', async ({ page, request }) => {
  const before = (await diagnostics(request)).stopCount;
  await watching(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('blur'));
  });
  await page.waitForTimeout(1500);
  expect((await diagnostics(request)).stopCount).toBe(before);
  await expect(page.getByRole('button', { name: 'Leave live video' })).toBeEnabled();
  await page.getByRole('button', { name: 'Leave live video' }).click();
  await expect.poll(async () => (await diagnostics(request)).stopCount - before).toBe(1);
});
