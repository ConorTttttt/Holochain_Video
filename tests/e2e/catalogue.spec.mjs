import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';

test('catalogue tab is visible, requires real Holochain and refuses to self-approve', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button',{ name:'Catalogue proposals' }).click();
  await expect(page.getByRole('heading',{name:'Holochain catalogue proposals',level:2})).toBeVisible();
  await expect(page.getByText('PUBLIC METADATA PROPOSAL', {exact:false})).toBeVisible();
  const submit=page.getByRole('button',{name:'Create signed review proposal'});
  await expect(submit).toBeDisabled();
  await page.getByLabel('Import quarantine receipt JSON').setInputFiles(resolve('tests/fixtures/quarantine-receipt.json'));
  await expect(page.getByText('Test clip for catalogue')).toBeVisible();
  await page.getByLabel('I understand that the title', { exact:false }).check();
  await expect(submit).toBeDisabled(); // no fake Holochain connection
});

test('catalogue import blocks claim of preverified rights, and links remain accessible on mobile', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('navigation',{name:'Development sections'}).getByRole('button',{name:'Catalogue proposals'}).click();
  await expect(page.getByRole('heading',{name:'Holochain catalogue proposals',level:2})).toBeVisible();
  const wrong=JSON.parse(await (await import('node:fs/promises')).readFile('tests/fixtures/quarantine-receipt.json','utf8'));
  wrong.rightsVerified=true;
  await page.getByLabel('Import quarantine receipt JSON').setInputFiles({
    name:'forged.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wrong))
  });
  await expect(page.getByRole('alert')).toContainText('completed, unreviewed');
  await expect(page.getByRole('button',{name:'Create signed review proposal'})).toBeDisabled();
});
