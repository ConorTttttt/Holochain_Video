// Browser regression tests for the catalogue App API connection.
// The page keeps its real CSP, real native WebSocket constructor and real
// libsodium WebAssembly; only the conductor end of the socket is simulated
// (Playwright routeWebSocket), speaking the Holochain 0.7 msgpack envelope.
// All credentials are synthetic and generated per run.
import { test, expect } from '@playwright/test';
import { createHash, generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { resolve } from 'node:path';
import { encode, decode } from '@msgpack/msgpack';
import { fakeAgentPubKey, fakeDnaHash, encodeHashToBase64 } from '@holochain/client';

const APP_WS = 'ws://127.0.0.1:65001/';
const b64 = (bytes) => Buffer.from(bytes).toString('base64');

async function syntheticGrant() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
  const seed = Buffer.from(privateKey.export({ format: 'jwk' }).d, 'base64url');
  const agent = await fakeAgentPubKey(1);
  const dna = await fakeDnaHash(2);
  // Holochain signing key: AgentPubKey-shaped wrapper around the ed25519 key.
  const signingKey = new Uint8Array([0x84, 0x20, 0x24, ...pub, 0, 0, 0, 0]);
  const token = [...randomBytes(64)];
  const capSecret = randomBytes(64);
  const file = {
    schema: 'holochain-video.local-app-auth.v1', appId: 'video_catalogue', port: 65001,
    token, cellId: [encodeHashToBase64(dna), encodeHashToBase64(agent)],
    credentials: {
      capSecret: b64(capSecret), signingKey: b64(signingKey),
      keyPair: { publicKey: b64(pub), privateKey: b64(Buffer.concat([seed, pub])) }
    }
  };
  return { file, agent, dna, publicKey, capSecret, signingKey, token,
    secrets: [file.credentials.capSecret, file.credentials.keyPair.privateKey, b64(token),
      capSecret.toString('hex')] };
}

const appInfo = (g) => ({
  installed_app_id: 'video_catalogue', agent_pub_key: g.agent, status: { type: 'enabled' },
  cell_info: { video_catalogue: [{ type: 'provisioned', value: { cell_id: [g.dna, g.agent], dna_modifiers: {}, name: 'video_catalogue' } }] }
});

// Minimal App API: authenticate, app_info, call_zome (signature verified).
async function simulateAppApi(page, g, { rejectToken = false, zome = {} } = {}) {
  const state = { authenticated: false, signedCalls: [], proposals: [] };
  await page.routeWebSocket(APP_WS, (ws) => {
    const reply = (id, payload) => ws.send(Buffer.from(encode({ id, type: 'response', data: encode(payload) })));
    ws.onMessage((raw) => {
      const msg = decode(Buffer.from(raw));
      if (msg.type === 'authenticate') {
        const { token } = decode(msg.data);
        const ok = !rejectToken && Buffer.from(token).equals(Buffer.from(g.token));
        if (!ok) { ws.close({ code: 4001, reason: 'invalid token' }); return; }
        state.authenticated = true;
        return;
      }
      const req = decode(msg.data);
      if (!state.authenticated) { ws.close(); return; }
      if (req.type === 'app_info') return reply(msg.id, { type: 'app_info', value: appInfo(g) });
      if (req.type !== 'call_zome') return reply(msg.id, { type: 'error', value: { type: 'internal_error', value: 'unsupported' } });
      const { bytes, signature } = req.value;
      const digest = createHash('sha512').update(bytes).digest();
      const params = decode(bytes);
      const sigOk = verify(null, digest, g.publicKey, Buffer.from(signature));
      const grantOk = Buffer.from(params.cap_secret).equals(g.capSecret) &&
        Buffer.from(params.provenance).equals(Buffer.from(g.signingKey));
      state.signedCalls.push({ fn: params.fn_name, sigOk, grantOk });
      if (!sigOk || !grantOk) {
        return reply(msg.id, { type: 'error', value: { type: 'zome_call_unauthorized',
          value: 'Call was not authorized with reason BadCapGrant, cap secret Some(' + Buffer.from(params.cap_secret).toString('hex') + ')' } });
      }
      const override = zome[params.fn_name];
      if (override) return reply(msg.id, override(decode(params.payload)));
      let result;
      if (params.fn_name === 'my_agent_key') result = g.agent;
      else if (params.fn_name === 'my_reviewer_authority') result = false;
      else if (params.fn_name === 'my_video_proposals') result = state.proposals;
      else if (params.fn_name === 'submit_video_proposal') {
        const input = decode(params.payload);
        state.lastInput = input;
        const hash = new Uint8Array([0x84, 0x29, 0x24, ...randomBytes(36)]);
        state.proposals.push({ action_hash: hash, proposal: { ...input,
          publisher: encodeHashToBase64(g.agent), status: 'awaiting_review',
          rights_verified: false, publicly_playable: false } });
        result = hash;
      }
      reply(msg.id, { type: 'zome_called', value: encode(result) });
    });
  });
  return state;
}

async function openCatalogue(page) {
  const problems = [];
  page.on('console', (m) => { if (/Content Security Policy|CompileError|WebAssembly/i.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto('/');
  await page.getByRole('button', { name: 'Catalogue proposals' }).first().click();
  return problems;
}
const importAuth = (page, data, name = 'auth.json') => page.getByLabel('Import local catalogue authentication file')
  .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)) });

test('connects with a valid auth file: WASM signing under real CSP, agent shown, no secrets rendered', async ({ page }) => {
  const g = await syntheticGrant();
  const state = await simulateAppApi(page, g);
  const problems = await openCatalogue(page);
  await importAuth(page, g.file);
  await expect(page.getByRole('status').first()).toContainText('signing grant loaded');
  await expect(page.getByLabel('App authentication token')).toHaveValue('');
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  const agentB64 = encodeHashToBase64(g.agent);
  await expect(page.getByRole('status').first()).toContainText('Connected as ' + agentB64 + ' · signed call verified');
  await expect(page.getByText('App: video_catalogue · Agent:')).toContainText(agentB64);
  await expect(page.getByText('No signed proposals found for this connected agent.')).toBeVisible();
  // libsodium (WASM) produced a valid ed25519 signature with the imported grant.
  expect(state.signedCalls.map(c => c.fn)).toEqual(expect.arrayContaining(['my_agent_key', 'my_video_proposals', 'my_reviewer_authority']));
  expect(state.signedCalls.every(c => c.sigOk && c.grantOk)).toBe(true);
  expect(problems).toEqual([]);
  const html = await page.content();
  for (const s of g.secrets) expect(html.includes(s)).toBe(false);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('malformed auth files are rejected without connecting', async ({ page }) => {
  const g = await syntheticGrant();
  await openCatalogue(page);
  await importAuth(page, '{not json');
  await expect(page.getByRole('alert')).toContainText('Invalid local auth file');
  await importAuth(page, { ...g.file, schema: 'something-else' });
  await expect(page.getByRole('alert')).toContainText('unrecognised or missing schema identifier');
  const shortKey = structuredClone(g.file);
  shortKey.credentials.keyPair.privateKey = b64(randomBytes(32));
  await importAuth(page, shortKey);
  await expect(page.getByRole('alert')).toContainText('Invalid signing key length');
  expect(await page.content()).not.toContain(shortKey.credentials.capSecret);
  await expect(page.getByRole('status').first()).toHaveText('No Holochain App API connection');
});

test('rejected or expired token is reported as a token problem, not an unreachable conductor', async ({ page }) => {
  const g = await syntheticGrant();
  await simulateAppApi(page, g, { rejectToken: true });
  await openCatalogue(page);
  await importAuth(page, g.file);
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  await expect(page.getByRole('alert')).toContainText('Authentication token expired, already used, or rejected');
  await expect(page.getByRole('status').first()).toHaveText('Not connected');
});

test('signing grant rejected by conductor never renders the echoed cap secret', async ({ page }) => {
  const g = await syntheticGrant();
  await simulateAppApi(page, g);
  await openCatalogue(page);
  const wrong = structuredClone(g.file);
  wrong.credentials.capSecret = b64(randomBytes(64));
  await importAuth(page, wrong);
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  await expect(page.getByRole('alert')).toContainText('rejected the signing grant');
  const html = await page.content();
  expect(html).not.toContain(Buffer.from(wrong.credentials.capSecret, 'base64').toString('hex'));
  expect(html).not.toContain(wrong.credentials.capSecret);
  await expect(page.getByRole('status').first()).toHaveText('Not connected');
});

test('signing credentials missing (token only) is reported distinctly', async ({ page }) => {
  const g = await syntheticGrant();
  await simulateAppApi(page, g);
  await openCatalogue(page);
  await page.getByLabel('App authentication token').fill(b64(g.token));
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  await expect(page.getByRole('alert')).toContainText('No signing credentials are installed');
});

test('a WebSocket that cannot open is reported as App API unavailable, and connect-src stays pinned', async ({ page }) => {
  // Chrome reports "nothing listening", "origin refused" and "CSP blocked" the
  // same way (error before open). Port 65002 is outside the pinned connect-src,
  // so this is deterministic in CI and locally and also proves the pin holds.
  const csp = [];
  page.on('console', (m) => { if (/connect-src/.test(m.text())) csp.push(m.text()); });
  const g = await syntheticGrant();
  await openCatalogue(page);
  await importAuth(page, g.file);
  await page.getByLabel('App API port').fill('65002');
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  await expect(page.getByRole('alert')).toContainText('Unable to open the local Holochain App API WebSocket');
  await expect(page.getByRole('alert')).not.toContainText('token');
  await expect(page.getByRole('status').first()).toHaveText('Not connected');
  expect(csp.some((t) => t.includes('ws://127.0.0.1:65002'))).toBe(true);
});

test('connection closed during a call is reported as an unexpected close', async ({ page }) => {
  const g = await syntheticGrant();
  await page.routeWebSocket(APP_WS, (ws) => {
    ws.onMessage((raw) => {
      const msg = decode(Buffer.from(raw));
      if (msg.type === 'request' && decode(msg.data).type === 'app_info') {
        ws.send(Buffer.from(encode({ id: msg.id, type: 'response', data: encode({ type: 'app_info', value: appInfo(g) }) })));
      } else if (msg.type === 'request') {
        ws.close({ code: 4000, reason: 'conductor went away' });
      }
    });
  });
  await openCatalogue(page);
  await importAuth(page, g.file);
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  await expect(page.getByRole('alert')).toContainText('closed unexpectedly');
});

test('proposal flow: consent required, publisher from agent, awaiting_review, never rights-verified or playable', async ({ page }) => {
  const g = await syntheticGrant();
  const state = await simulateAppApi(page, g);
  await openCatalogue(page);
  await importAuth(page, g.file);
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  await expect(page.getByRole('status').first()).toContainText('signed call verified');
  const forged = JSON.parse(await (await import('node:fs/promises')).readFile('tests/fixtures/quarantine-receipt.json', 'utf8'));
  await page.getByLabel('Import quarantine receipt JSON').setInputFiles({ name: 'forged.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...forged, rightsVerified: true })) });
  await expect(page.getByRole('alert')).toContainText('completed, unreviewed');
  await page.getByLabel('Import quarantine receipt JSON').setInputFiles(resolve('tests/fixtures/quarantine-receipt.json'));
  const submit = page.getByRole('button', { name: 'Create signed review proposal' });
  await expect(submit).toBeDisabled(); // consent not yet given
  await page.getByLabel('I understand that the title', { exact: false }).check();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByText('Signed proposal recorded:')).toBeVisible();
  expect(state.lastInput.source_sha256).toBe(forged.sha256);
  expect(Object.keys(state.lastInput)).not.toContain('publisher');
  expect(Object.keys(state.lastInput)).not.toContain('rights_verified');
  const record = page.locator('.catalogue-record', { hasText: 'awaiting_review' });
  await expect(record).toContainText('Test clip for catalogue');
  await expect(record).toContainText('Rights verified: false · Publicly playable: false');
  expect(state.signedCalls.every(c => c.sigOk && c.grantOk)).toBe(true);
});

test('zome validation rejection is shown scrubbed', async ({ page }) => {
  const g = await syntheticGrant();
  const leak = 'cd'.repeat(40);
  await simulateAppApi(page, g, { zome: { submit_video_proposal: () => ({ type: 'error',
    value: { type: 'ribosome_error', value: 'Wasm runtime error: Guest("source hash invalid ' + leak + '")' } }) } });
  await openCatalogue(page);
  await importAuth(page, g.file);
  await page.getByRole('button', { name: 'Connect to Holochain' }).click();
  await expect(page.getByRole('status').first()).toContainText('signed call verified');
  await page.getByLabel('Import quarantine receipt JSON').setInputFiles(resolve('tests/fixtures/quarantine-receipt.json'));
  await page.getByLabel('I understand that the title', { exact: false }).check();
  await page.getByRole('button', { name: 'Create signed review proposal' }).click();
  await expect(page.getByRole('alert')).toContainText('The catalogue zome rejected the call');
  await expect(page.getByRole('alert')).toContainText('source hash invalid [redacted]');
});

for (const scenario of ['independent', 'self', 'unlisted', 'rejected-grant']) {
  test(`rights review signed browser flow: ${scenario}`, async ({page}) => {
    const g = await syntheticGrant();
    const hash = new Uint8Array([0x84,0x29,0x24,...randomBytes(36)]);
    const proposal = {action_hash:hash,proposal:{title:'Synthetic proposal',
      publisher:scenario === 'self' ? encodeHashToBase64(g.agent) : encodeHashToBase64(await fakeAgentPubKey(99)),
      source_sha256:'a'.repeat(64), status:'awaiting_review',rights_verified:false,publicly_playable:false}};
    let input;
    const response = value => ({type:'zome_called',value:encode(value)});
    const state = await simulateAppApi(page,g,{zome:{
      my_reviewer_authority:()=>response(scenario !== 'unlisted'),
      get_video_proposal:()=>response(proposal),
      get_rights_reviews:()=>response([]),
      submit_rights_review:payload=>{
        input=payload;
        return scenario === 'rejected-grant' ? {type:'error',value:{type:'zome_call_unauthorized',
          value:'BadCapGrant '+g.capSecret.toString('hex')}} : response(hash);
      }
    }});
    await openCatalogue(page);await importAuth(page,g.file);
    await page.getByRole('button',{name:'Connect to Holochain'}).click();
    await expect(page.getByRole('status').first()).toContainText('signed call verified');
    await page.getByLabel('Review proposal action hash').fill(encodeHashToBase64(hash));
    await page.getByRole('button',{name:'Inspect proposal and findings'}).click();
    const submit=page.getByRole('button',{name:'Record signed review finding'});
    if (scenario==='self'||scenario==='unlisted') {
      await expect(submit).toBeDisabled();
      expect(state.signedCalls.some(c=>c.fn==='submit_rights_review')).toBe(false);
    } else {
      await expect(submit).toBeEnabled();await submit.click();
      if(scenario==='independent') await expect(page.getByText('Independent review finding signed and recorded.',{exact:false})).toBeVisible();
      else await expect(page.getByRole('alert')).toContainText('rejected the signing grant');
      expect(Object.keys(input).sort()).toEqual(['finding','proposal_hash','reason_code']);
      expect(state.signedCalls.every(c=>c.sigOk&&c.grantOk)).toBe(true);
    }
    for(const secret of g.secrets) expect(await page.content()).not.toContain(secret);
    await expect(page.getByText('Publicly playable: false')).toBeVisible();
  });
}
