import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolveConfig } from 'vite';
import {
  parseDevPort, devAuthority, devOrigin, httpRequestAllowed, websocketAllowed, cspForPort, DEFAULT_DEV_PORT
} from '../scripts/moq-dev-config.mjs';

test('default port stays 5173 when HOLO_MOQ_DEV_PORT is unset', () => {
  assert.equal(parseDevPort(undefined), 5173);
  assert.equal(DEFAULT_DEV_PORT, 5173);
});

test('accepts an explicit valid port', () => {
  assert.equal(parseDevPort('5174'), 5174);
  assert.equal(parseDevPort('1024'), 1024);
  assert.equal(parseDevPort('65535'), 65535);
});

test('rejects invalid ports with a message naming the variable', () => {
  for (const bad of ['', ' 5174', '5174 ', '0', '80', '1023', '65536', '99999', '-1', '5.5', '0x1400', '1e4', 'abc', '5174;x', '005174000']) {
    assert.throws(() => parseDevPort(bad), /HOLO_MOQ_DEV_PORT/, `should reject ${JSON.stringify(bad)}`);
  }
});

test('rejects the Rust control-surface port', () => {
  assert.throws(() => parseDevPort('4480'), /reserved/);
});

test('HTTP policy: exact Host, non-GET requires exact same-origin Origin', () => {
  const p = 5174;
  const ok = { method: 'POST', host: '127.0.0.1:5174', origin: 'http://127.0.0.1:5174' };
  assert.equal(httpRequestAllowed(ok, p), true);
  assert.equal(httpRequestAllowed({ ...ok, method: 'GET', origin: undefined }, p), true);
  // Default-port identity must not be accepted when another port is selected, and vice versa.
  assert.equal(httpRequestAllowed({ ...ok, host: '127.0.0.1:5173' }, p), false);
  assert.equal(httpRequestAllowed({ ...ok, origin: 'http://127.0.0.1:5173' }, p), false);
  assert.equal(httpRequestAllowed({ ...ok, origin: 'http://localhost:5174' }, p), false);
  assert.equal(httpRequestAllowed({ ...ok, host: 'localhost:5174' }, p), false);
  assert.equal(httpRequestAllowed({ ...ok, origin: undefined }, p), false);
  assert.equal(httpRequestAllowed({ ...ok, origin: 'http://evil.example' }, p), false);
  assert.equal(httpRequestAllowed({ ...ok, host: undefined }, p), false);
  assert.equal(httpRequestAllowed({ method: 'POST', host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' }, 5173), true);
});

test('WebSocket policy needs same-origin Host AND Origin for the selected port', () => {
  const ok = { host: devAuthority(5174), origin: devOrigin(5174) };
  assert.equal(websocketAllowed(ok, 5174), true);
  assert.equal(websocketAllowed({ ...ok, origin: undefined }, 5174), false);
  assert.equal(websocketAllowed({ ...ok, origin: devOrigin(5173) }, 5174), false);
  assert.equal(websocketAllowed({ ...ok, host: devAuthority(5173) }, 5174), false);
  assert.equal(websocketAllowed({ ...ok, origin: 'null' }, 5174), false);
});

test('CSP swaps only the pinned HMR websocket entry and never widens', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(cspForPort(html, 5173), html);
  const out = cspForPort(html, 5174);
  assert.match(out, /ws:\/\/127\.0\.0\.1:5174/);
  assert.doesNotMatch(out, /ws:\/\/127\.0\.0\.1:5173/);
  assert.doesNotMatch(out, /ws:\/\/127\.0\.0\.1:\*/);
  assert.doesNotMatch(out, /ws:\/\/\*/);
  assert.equal(out.replace('5174', '5173'), html);
});

async function resolveWithEnv(env) {
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  try {
    return await resolveConfig({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, logLevel: 'silent' }, 'serve');
  } finally {
    for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
}

test('vite.config.ts: default 5173, strictPort, loopback only, bridge off', async () => {
  const c = await resolveWithEnv({ HOLO_MOQ_DEV_PORT: undefined, HOLO_MOQ_DEV_BRIDGE: undefined });
  assert.equal(c.server.port, 5173);
  assert.equal(c.server.strictPort, true);
  assert.equal(c.server.host, '127.0.0.1');
  assert.equal(c.server.proxy, undefined);
});

test('vite.config.ts: HOLO_MOQ_DEV_PORT=5174 moves server, guard and proxy together', async () => {
  const c = await resolveWithEnv({ HOLO_MOQ_DEV_PORT: '5174', HOLO_MOQ_DEV_BRIDGE: '1' });
  assert.equal(c.server.port, 5174);
  assert.equal(c.server.strictPort, true);
  assert.equal(c.server.host, '127.0.0.1');
  assert.equal(c.server.proxy['/moq-lab'].target, 'http://127.0.0.1:4480');
  assert.ok(c.plugins.some((p) => p.name === 'local-moq-guard'));
  const csp = c.plugins.find((p) => p.name === 'local-dev-csp-port');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(csp.transformIndexHtml(html), /ws:\/\/127\.0\.0\.1:5174/);
});

test('vite.config.ts rejects an invalid port', async () => {
  await assert.rejects(resolveWithEnv({ HOLO_MOQ_DEV_PORT: 'nope' }), /HOLO_MOQ_DEV_PORT/);
});

test('run-moq-dev exits 2 with a clear error on invalid or unsupported values', () => {
  const run = (args, port) => spawnSync(process.execPath, [new URL('../scripts/run-moq-dev.mjs', import.meta.url).pathname, ...args],
    { env: { ...process.env, HOLO_MOQ_DEV_PORT: port }, encoding: 'utf8', timeout: 15000 });
  for (const bad of ['abc', '80', '4480', '70000', '']) {
    const r = run([], bad);
    assert.equal(r.status, 2, `port ${JSON.stringify(bad)}`);
    assert.match(r.stderr, /HOLO_MOQ_DEV_PORT/);
  }
  const desktop = run(['desktop'], '5174');
  assert.equal(desktop.status, 2);
  assert.match(desktop.stderr, /desktop/);
});
