// Opt-in, real conductor: the browser imports a private auth file, connects,
// signs zome calls in WASM and reads proposals. Never prints credentials.
//   CATALOGUE_LIVE_AUTH=<private auth file>           (required)
//   CATALOGUE_LIVE_UPSTREAM_PORT=<isolated App API>   pipe the CSP-pinned
//       ws://127.0.0.1:65001 to an isolated test conductor on another port
//   CATALOGUE_LIVE_SUBMIT=1   also create a SYNTHETIC proposal. Writes an
//       immutable DHT entry: only use against an isolated, offline conductor.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import WebSocket from 'ws';

const authPath = process.env.CATALOGUE_LIVE_AUTH;
const upstream = process.env.CATALOGUE_LIVE_UPSTREAM_PORT;
const submit = process.env.CATALOGUE_LIVE_SUBMIT === '1';

test.skip(!authPath, 'CATALOGUE_LIVE_AUTH not set');

test('browser connects to a real conductor, signs calls and shows the authenticated agent', async ({ page }) => {
  const raw = JSON.parse(fs.readFileSync(authPath, 'utf8'));
  const problems = [];
  page.on('console', (m) => { if (/Content Security Policy|CompileError|WebAssembly/i.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  if (upstream) {
    await page.routeWebSocket('ws://127.0.0.1:65001/', (route) => {
      const up = new WebSocket('ws://127.0.0.1:' + Number(upstream), { origin: 'http://127.0.0.1:5173' });
      const queue = [];
      up.on('open', () => { for (const m of queue.splice(0)) up.send(m); });
      up.on('message', (data) => route.send(Buffer.from(data)));
      up.on('close', (code) => route.close({ code: code === 1005 || code === 1006 ? 1000 : code }));
      route.onMessage((m) => up.readyState === WebSocket.OPEN ? up.send(m) : queue.push(m));
      route.onClose(() => up.close());
    });
  }
  await page.goto('/');
  await page.getByRole('button', { name: 'Catalogue proposals' }).first().click();
  await page.getByLabel('Import local catalogue authentication file').setInputFiles(authPath);
  await expect(page.getByRole('status').first()).toContainText('signing grant loaded');
  if (upstream) await page.getByLabel('App API port').fill('65001');
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  const agent = raw.cellId[1];
  await expect(page.getByRole('status').first()).toContainText('Connected as ' + agent + ' · signed call verified');
  await expect(page.getByText('App: video_catalogue · Agent:')).toContainText(agent);
  await expect(page.getByRole('alert')).toHaveCount(0);
  if (submit) {
    await page.getByLabel('Import quarantine receipt JSON').setInputFiles({ name: 'synthetic.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ schema: 'holochain-video.ingest-receipt.v1', id: 'c'.repeat(32), state: 'quarantined',
        bytes: 4242, sha256: 'd'.repeat(64), title: 'Synthetic isolated test ' + Date.now(), creator: 'Synthetic tester',
        offerIntent: 'free', rightsBasis: 'original', exportPermissionClaimed: false,
        rightsVerified: false, published: false, transcodeStarted: false })) });
    const button = page.getByRole('button', { name: 'Create signed review proposal' });
    await expect(button).toBeDisabled();
    await page.getByLabel('I understand that the title', { exact: false }).check();
    await button.click();
    await expect(page.getByText('Signed proposal recorded:')).toBeVisible();
    const record = page.locator('.catalogue-record', { hasText: 'Synthetic isolated test' }).filter({ hasText: 'awaiting_review' });
    await expect(record.first()).toContainText('Rights verified: false · Publicly playable: false');
  }
  expect(problems).toEqual([]);
  const html = await page.content();
  for (const s of [raw.credentials.capSecret, raw.credentials.keyPair.privateKey, Buffer.from(raw.token).toString('base64')]) {
    expect(html.includes(s)).toBe(false);
  }
});
