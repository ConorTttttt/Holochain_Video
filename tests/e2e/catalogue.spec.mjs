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


test('catalogue CSP permits Holochain WebAssembly without allowing dynamic JavaScript eval', async ({ page }) => {
  // page.evaluate() uses DevTools injection, which can bypass page CSP. Instead
  // execute an ordinary same-origin external script, served only during this
  // test, and exercise both APIs inside that page-controlled script.
  await page.route('**/__catalogue_csp_probe.js', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        window.__catalogueCspProbe = (async () => {
          const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
          let wasmWorks = false;
          try {
            const wasm = await WebAssembly.instantiate(bytes);
            wasmWorks = wasm.instance instanceof WebAssembly.Instance;
          } catch (e) {
            wasmWorks = false;
          }
          let evalBlocked = false;
          try {
            (0, eval)('1 + 1');
          } catch (e) {
            evalBlocked = e instanceof EvalError;
          }
          return { wasmWorks, evalBlocked };
        })();
      `
    });
  });
  await page.goto('/');
  await page.addScriptTag({ url: '/__catalogue_csp_probe.js' });
  const result = await page.evaluate(() => window.__catalogueCspProbe);
  expect(result).toEqual({ wasmWorks: true, evalBlocked: true });
});
