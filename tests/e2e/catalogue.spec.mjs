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

test('catalogue CSP permits Holochain WebAssembly compilation but forbids JavaScript eval', async ({ page }) => {
  await page.goto('/');
  // The Holochain client initialises signing via WebAssembly.instantiate; a
  // policy with only script-src 'self' blocks this API in Chromium.
  const wasm = await page.evaluate(async () => {
    const emptyModule = new Uint8Array([0,97,115,109,1,0,0,0]);
    const compiled = await WebAssembly.instantiate(emptyModule);
    return compiled.instance instanceof WebAssembly.Instance;
  });
  expect(wasm).toBe(true);
  // wasm-unsafe-eval is narrower than unsafe-eval; dynamic JS evaluation
  // must remain blocked in browser content.
  const jsEvalBlocked = await page.evaluate(() => {
    try { (0, eval)('1 + 1'); return false; }
    catch (error) { return error instanceof EvalError; }
  });
  expect(jsEvalBlocked).toBe(true);
});
