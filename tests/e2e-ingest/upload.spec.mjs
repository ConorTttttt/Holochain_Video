import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';

test('Creator Studio uploads a rights draft and synthetic MP4 to local quarantine', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button',{name:'Creator Studio'}).click();
  await page.locator('#creator-video').setInputFiles(resolve('public/demo/demo.mp4'));
  await page.getByRole('textbox',{name:'Video title'}).fill('Synthetic upload test');
  await page.getByRole('textbox',{name:'Creator display name'}).fill('Test creator');
  await page.getByLabel('I confirm that I have the rights to distribute this work.').check();
  await page.getByLabel('I may stream this work to viewers.').check();
  await page.getByLabel('I may transcode it into adaptive streaming formats.').check();
  await expect(page.getByRole('button',{name:'Upload to local quarantine'})).toBeEnabled();
  await page.getByRole('button',{name:'Upload to local quarantine'}).click();
  await expect(page.getByText('Upload received — held for review')).toBeVisible({timeout:45000});
  await expect(page.locator('.ingest-receipt')).toContainText('Quarantined');
  await expect(page.locator('.ingest-receipt')).toContainText('Synthetic upload test');
  await expect(page.locator('.ingest-receipt code')).toHaveText(/^[a-f0-9]{64}$/);
});

test('upload is blocked until distribution and transcode rights are confirmed', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button',{name:'Creator Studio'}).click();
  await page.locator('#creator-video').setInputFiles(resolve('public/demo/demo.mp4'));
  await page.getByRole('textbox',{name:'Video title'}).fill('Incomplete rights');
  await page.getByRole('textbox',{name:'Creator display name'}).fill('Uploader');
  await page.getByRole('button',{name:'Upload to local quarantine'}).click();
  await expect(page.getByRole('alert')).toContainText('permission');
  await expect(page.getByTestId('ingest-phase')).toContainText('idle');
});
