import { test, expect } from '@playwright/test';

// User-facing failure feedback against the MOCK Rust-compatible service (no real video,
// admission or transport). The mock reports the same `last_error_kind` values Rust does.
async function openLab(page) {
  await page.addInitScript(() => {
    window.VideoDecoder = class { static async isConfigSupported() { return { supported: true }; } configure() {} decode() {} close() {} };
    window.EncodedVideoChunk = class { constructor(init) { Object.assign(this, init); } };
  });
  await page.goto('/');
  await page.getByRole('button', { name: /MOQ live lab/i }).click();
  await expect(page.getByRole('heading', { name: 'Holochain MOQ live lab' })).toBeVisible();
}
const card = (page, title) => page.locator('article.live-session', { hasText: title });
const watch = (page, title) => card(page, title).getByRole('button', { name: 'Watch via MoQ' });

test('private-session denial shows an accessible access-denied alert and no video evidence', async ({ page }) => {
  const logs = []; page.on('console', m => logs.push(m.text()));
  await openLab(page);
  await watch(page, 'MOCK private session').click();
  const alert = page.getByRole('alert').filter({ hasText: 'Access denied' });
  await expect(alert).toHaveText('Access denied. You do not have permission to watch this stream.', { timeout: 10000 });
  await expect(page.getByRole('button', { name: 'Leave live video' })).toBeDisabled();
  await expect(page.locator('.diagnostics')).toContainText('Frames displayed0');
  await expect(page.getByTestId('stats-ended')).toHaveCount(0);
  // Raw server text (agent identifiers, internal wording) is never shown to the user ...
  await expect(page.locator('body')).not.toContainText('refused this agent');
  // ... and the developer log carries only a redacted one-line diagnostic.
  expect(logs.some(l => /kind=unauthorized/.test(l))).toBe(true);
  await page.screenshot({ path: 'test-results/live-denied.png', fullPage: false });
});

test('unreachable publisher shows the unavailable message without internal detail', async ({ page }) => {
  const logs = []; page.on('console', m => logs.push(m.text()));
  await openLab(page);
  await watch(page, 'MOCK offline publisher').click();
  await expect(page.getByRole('alert').filter({ hasText: 'currently unavailable' }))
    .toHaveText('This stream is currently unavailable. Please try again later.', { timeout: 10000 });
  await expect(page.locator('body')).not.toContainText('uhCAk');
  expect(logs.filter(l => /uhCAk/.test(l))).toEqual([]);
  await page.screenshot({ path: 'test-results/live-unavailable.png', fullPage: false });
});

test('starting a new watch clears the previous error immediately', async ({ page }) => {
  await openLab(page);
  await watch(page, 'MOCK private session').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Access denied' })).toBeVisible({ timeout: 10000 });
  await watch(page, 'MOCK synthetic session').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Access denied' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Leave live video' })).toBeEnabled();
  await page.getByRole('button', { name: 'Leave live video' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Left the live video session' })).toBeVisible();
});
