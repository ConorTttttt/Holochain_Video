import { test, expect } from '@playwright/test';

test('loads the shared web app and the native MP4 fixture', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Playback lab' }).click();
  await expect(page.getByRole('heading', { name: /Video playback laboratory/i })).toBeVisible();
  await page.getByRole('button', { name: 'Play demo MP4' }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic MP4 demo' })).toBeVisible();
  await expect(page.locator('video')).toHaveCount(1);
  await expect.poll(() => page.locator('video').evaluate(el => el.readyState),
    { timeout: 30000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(page.getByRole('status', { name: '' }).filter({ hasText: 'Started from the beginning' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry source' }).click();
  await expect(page.locator('video')).toHaveCount(1);
});

test('HLS test manifest loads and renders media metadata', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Playback lab' }).click();
  const response = page.waitForResponse(r => r.url().endsWith('/vod-test/master.m3u8'));
  await page.getByRole('button', { name: 'Play packaged HLS' }).click();
  const result = await response;
  expect(result.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Packaged HLS VOD demo' })).toBeVisible();
  await expect.poll(() => page.locator('video').evaluate(el => el.readyState),
    { timeout: 30000 }).toBeGreaterThan(0);
});

test('restores resume position for an opaque demo ID and not a URL', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Playback lab' }).click();
  await page.evaluate(() => {
    localStorage.setItem('holochain-video:resume:v1:demo-mp4', JSON.stringify({
      position: 5, duration: 12, updatedAt: Date.now()
    }));
  });
  await page.getByRole('button', { name: 'Play demo MP4' }).click();
  await expect.poll(() => page.locator('video').evaluate(el => el.currentTime),
    { timeout: 30000 }).toBeGreaterThan(4);
  await expect(page.getByText(/Resumed from 00:05/)).toBeVisible();
});


test('actually decodes and advances MP4 and packaged HLS after a seek/source switch', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Playback lab' }).click();
  const video = page.locator('video');

  await page.getByRole('button', { name: 'Play demo MP4' }).click();
  await expect.poll(() => video.evaluate(el => el.readyState), { timeout: 30000 }).toBeGreaterThan(0);
  await video.evaluate(async el => { el.muted = true; await el.play(); });
  await expect.poll(() => video.evaluate(el => el.currentTime), { timeout: 20000 }).toBeGreaterThan(0.25);
  await video.evaluate(el => { el.currentTime = 6; });
  await expect.poll(() => video.evaluate(el => el.currentTime), { timeout: 20000 }).toBeGreaterThan(5);

  await page.getByRole('button', { name: 'Play packaged HLS' }).click();
  await expect.poll(() => video.evaluate(el => el.readyState), { timeout: 30000 }).toBeGreaterThan(0);
  await video.evaluate(async el => { el.muted = true; await el.play(); });
  await expect.poll(() => video.evaluate(el => el.currentTime), { timeout: 20000 }).toBeGreaterThan(0.25);
});
