import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

test('creator can preview a local fixture and download an unpublished original-content draft', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', {name: 'Creator Studio'}).click();
  await expect(page.getByRole('heading', {name: 'Creator Studio', level:2})).toBeVisible();
  await page.locator('#creator-video').setInputFiles(resolve('public/demo/demo.mp4'));
  await expect(page.getByTestId('creator-file')).toContainText('demo.mp4');
  await expect.poll(() => page.locator('.studio-preview video').evaluate(el => el.readyState), { timeout: 20000 }).toBeGreaterThan(0);
  await page.getByRole('textbox', { name: 'Video title' }).fill('My test film');
  await page.getByRole('textbox', { name: 'Creator display name' }).fill('Test Creator');
  await page.getByLabel('I confirm that I have the rights to distribute this work.').check();
  await page.getByLabel('I may stream this work to viewers.').check();
  await page.getByLabel('I may transcode it into adaptive streaming formats.').check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download creator draft JSON'}).click();
  const doc = await download;
  const payload = JSON.parse(await readFile(await doc.path(), 'utf8'));
  expect(payload.title).toBe('My test film');
  expect(payload.creator).toBe('Test Creator');
  expect(payload.status).toBe('draft');
  expect(payload.offerIntent).toBe('free');
  expect(payload.rights.basis).toBe('original');
  expect(JSON.stringify(payload)).not.toContain('blob:');
  expect(JSON.stringify(payload)).not.toContain('/home/');
});

test('licensed film requires a reference and permanent offline export requires permission', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', {name: 'Creator Studio'}).click();
  await page.locator('#creator-video').setInputFiles(resolve('public/demo/demo.mp4'));
  await page.getByRole('textbox', { name: 'Video title' }).fill('Licensed film');
  await page.getByRole('textbox', { name: 'Creator display name' }).fill('Distributor');
  await page.getByLabel('Content rights basis').selectOption('licensed');
  await page.getByLabel('Intended offering').selectOption('permanent-export');
  await page.getByLabel('I confirm that I have the rights to distribute this work.').check();
  await page.getByLabel('I may stream this work to viewers.').check();
  await page.getByLabel('I may transcode it into adaptive streaming formats.').check();
  await page.getByRole('button', {name: 'Download creator draft JSON'}).click();
  await expect(page.getByRole('alert')).toContainText('reference');
  await page.getByRole('textbox', {name:'Licence reference'}).fill('Licence-ABC-2026');
  await page.getByRole('button', {name: 'Download creator draft JSON'}).click();
  await expect(page.getByRole('alert')).toContainText('exportable-file');
  await page.getByLabel('My rights also permit buyers to receive an exportable offline file.').check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download creator draft JSON'}).click();
  const payload = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(payload.offerIntent).toBe('permanent-export');
  expect(payload.rights.mayExport).toBe(true);
  expect(payload.rights.licenseRef).toBe('Licence-ABC-2026');
});

test('Creator Studio is reachable on mobile even with sidebar hidden', async ({ page }) => {
  await page.setViewportSize({width: 390,height: 844});
  await page.goto('/');
  await page.getByRole('navigation',{name:'Development sections'}).getByRole('button',{name:'Creator Studio'}).click();
  await expect(page.getByRole('heading',{name:'Creator Studio',level:2})).toBeVisible();
});
