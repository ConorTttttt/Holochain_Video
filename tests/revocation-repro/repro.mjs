// Opt-in, disposable capability-only reproduction of the Holochain 0.7.0
// admin-revocation defect. NOT part of ordinary CI. See README.md.
// Runs one fresh conductor with no peers inside a private loopback-only
// network namespace; never touches an existing conductor or credential.
//
// For each grant shape (1, 2 or 7 listed functions, or all functions) it
// grants a disposable signing credential, revokes it through the Admin API,
// then calls with the old signer on the same App connection, a new App
// connection and after restarting the conductor. It also reads the
// conductor-authored Delete and compares deletes_entry_address with the
// grant Create's entry_hash.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, readlinkSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { AdminWebsocket, AppWebsocket, CellType, encodeHashToBase64 as b64,
  getSigningCredentials, setSigningCredentials } from '@holochain/client';

const [wasmDir, outDir] = process.argv.slice(2).map(p => p && resolve(p));
if (!wasmDir || !outDir) throw Error('Usage: node tests/revocation-repro/repro.mjs <wasm-dir> <output-dir>');
if (!process.env.PARENT_NET || readlinkSync('/proc/self/ns/net') === process.env.PARENT_NET) throw Error('Run only inside a new network namespace (see README).');
if (execFileSync('ip', ['route', 'show'], { encoding: 'utf8' }).trim() !== '' ||
    execFileSync('ip', ['-6', 'route', 'show', 'default'], { encoding: 'utf8' }).trim() !== '') throw Error('Namespace must have no routes.');

const ORIGIN = 'http://127.0.0.1:5173', PASS = 'disposable\n', ADMIN = 65300, APP = 65301;
const temp = mkdtempSync(join(tmpdir(), 'cap-revocation-repro-'));
const run = (cmd, args, options = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...options });
  if (r.status !== 0) throw Error(cmd + ' ' + args[0] + ' failed');
  return r.stdout;
};
let child;
try {
  const bundle = join(temp, 'bundle'); mkdirSync(bundle);
  writeFileSync(join(bundle, 'dna.yaml'), `manifest_version: "0"\nname: cap_repro\nintegrity:\n  network_seed: ~\n  properties: ~\n  zomes:\n    - name: cap_repro_integrity\n      path: ${JSON.stringify(join(wasmDir, 'cap_repro_integrity.wasm'))}\ncoordinator:\n  zomes:\n    - name: cap_repro\n      path: ${JSON.stringify(join(wasmDir, 'cap_repro.wasm'))}\n      dependencies:\n        - name: cap_repro_integrity\n`);
  run('hc', ['dna', 'pack', bundle]);
  writeFileSync(join(bundle, 'happ.yaml'), `manifest_version: "0"\nname: cap_repro\nroles:\n  - name: cap_repro\n    provisioning:\n      strategy: create\n      deferred: false\n    dna:\n      path: ./cap_repro.dna\n      modifiers:\n        network_seed: ~\n        properties: ~\n      installed_hash: ~\n      clone_limit: 0\n`);
  run('hc', ['app', 'pack', bundle]);
  const dir = join(temp, 'conductor'); mkdirSync(dir);
  run('hc', ['sandbox', '--piped', 'create', '--in-process-lair', '--root', dir, '--directories', 'cell', 'network', 'mem'], { cwd: dir, input: PASS });
  const config = join(readFileSync(join(dir, '.hc'), 'utf8').trim(), 'conductor-config.yaml');
  let yaml = readFileSync(config, 'utf8');
  for (const key of ['bootstrap_url', 'relay_url']) yaml = yaml.replace(new RegExp('^(\\s{2,}' + key + ':\\s*).*$', 'm'), (_, p) => p + "'http://127.0.0.1:9/'");
  yaml = yaml.replace(/^(\s+port:)\s*\d+\s*$/m, '$1 ' + ADMIN).replace(/allowed_origins:.*$/gm, 'allowed_origins: ' + JSON.stringify(ORIGIN))
    .replace(/^  advanced:[ \t]*(?:~|null)[ \t]*$/m, '  advanced: {irohTransport: {relayAllowPlainText: true}}');
  writeFileSync(config, yaml, { mode: 0o600 });

  const start = async () => {
    child = spawn('holochain', ['--piped', '--config-path', config], { cwd: dir, env: { ...process.env, RUST_LOG: 'error' }, stdio: ['pipe', 'ignore', 'ignore'] });
    child.stdin.end(PASS);
    for (let i = 0; i < 100; i++) {
      try { return await AdminWebsocket.connect({ url: new URL('ws://127.0.0.1:' + ADMIN), wsClientOptions: { origin: ORIGIN } }); }
      catch { await pause(200); }
    }
    throw Error('conductor did not start');
  };
  const stop = async admin => {
    await admin.client.close().catch(() => {});
    child.kill('SIGTERM');
    await Promise.race([new Promise(r => child.once('exit', r)), pause(20000)]);
    if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await new Promise(r => child.once('exit', r)); }
  };
  let admin = await start();
  const agent = await admin.generateAgentPubKey();
  const info = await admin.installApp({ installed_app_id: 'repro', agent_key: agent, source: { type: 'path', value: join(bundle, 'cap_repro.happ') } });
  await admin.enableApp({ installed_app_id: 'repro' });
  const cell = info.cell_info.cap_repro.find(x => x.type === CellType.Provisioned).value.cell_id;
  await admin.attachAppInterface({ port: APP, allowed_origins: ORIGIN });
  const app = async () => {
    const token = (await admin.issueAppAuthenticationToken({ installed_app_id: 'repro', expiry_seconds: 600, single_use: false })).token;
    return AppWebsocket.connect({ url: new URL('ws://127.0.0.1:' + APP), token, wsClientOptions: { origin: ORIGIN } });
  };
  // Only the conductor's BadCapGrant refusal counts as "denied".
  const call = async (ws, creds) => {
    setSigningCredentials(cell, creds);
    try { await ws.callZome({ cell_id: cell, zome_name: 'cap_repro', fn_name: 'f1', payload: null }, 15000); return 'authorized'; }
    catch (e) { return e.name === 'zome_call_unauthorized' && /with reason BadCapGrant\b/.test(e.message) ? 'denied' : 'other_error:' + e.name; }
  };
  const fns = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'];
  const shapes = [['listed-1', fns.slice(0, 1), 5], ['listed-2', fns.slice(0, 2), 5], ['listed-7', fns, 5], ['all', null, 2]];
  const cases = []; let ws = await app();
  for (const [shape, list, repeats] of shapes) {
    for (let rep = 0; rep < repeats; rep++) {
      await admin.authorizeSigningCredentials(cell, list ? { type: 'listed', value: list.map(f => ['cap_repro', f]) } : { type: 'all' });
      const creds = getSigningCredentials(cell);
      const grants = (await admin.listCapabilityGrants({ installed_app_id: 'repro', include_revoked: true })).flatMap(([, g]) => g)
        .filter(g => g.cap_grant.access.assignees?.some(k => b64(k) === b64(creds.signingKey)));
      if (grants.length !== 1) throw Error('expected one grant for the signer');
      const before = await call(ws, creds);
      await admin.revokeZomeCallCapability({ cell_id: cell, action_hash: grants[0].action_hash });
      const listedRevoked = (await admin.listCapabilityGrants({ installed_app_id: 'repro', include_revoked: true })).flatMap(([, g]) => g)
        .some(g => b64(g.action_hash) === b64(grants[0].action_hash) && g.revoked_at != null);
      cases.push({ shape, rep, creds, grant: b64(grants[0].action_hash), before, listedRevoked, sameConnection: await call(ws, creds) });
    }
  }
  // State dumps are JSON: hashes arrive as {type:'Buffer',data:[...]}.
  const hash = h => h == null ? null : b64(Uint8Array.from(Array.isArray(h?.data) ? h.data : h));
  const records = (await admin.dumpFullState({ cell_id: cell })).source_chain_dump.records;
  for (const c of cases) {
    const create = records.find(r => hash(r.action_address) === c.grant);
    const del = records.find(r => r.action?.data?.type === 'Delete' && hash(r.action.data.deletes_address) === c.grant);
    c.deleteEntryAddressMatchesGrant = hash(create?.action?.data?.entry_hash) != null &&
      hash(create.action.data.entry_hash) === hash(del?.action?.data?.deletes_entry_address);
  }
  const activeListingLength = (await admin.listCapabilityGrants({ installed_app_id: 'repro', include_revoked: false })).flatMap(([, g]) => g).length;
  const ws2 = await app();
  for (const c of cases) c.newConnection = await call(ws2, c.creds);
  await ws.client.close(); await ws2.client.close();
  await stop(admin); admin = await start();
  for (let i = 0; !(await admin.listCellIds()).some(id => b64(id[0]) === b64(cell[0]) && b64(id[1]) === b64(cell[1])); i++) {
    if (i > 300) throw Error('cell did not restart'); await pause(200);
  }
  const ws3 = await app();
  for (const c of cases) c.afterRestart = await call(ws3, c.creds);
  await ws3.client.close(); await stop(admin);
  const result = { holochain: run('holochain', ['--version']).trim(), includeRevokedFalseListingLength: activeListingLength,
    cases: cases.map(({ creds, grant, ...c }) => c) };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'revocation-repro.json'), JSON.stringify(result, null, 2) + '\n');
  for (const c of result.cases) console.log([c.shape, c.rep, c.before, c.sameConnection, c.newConnection, c.afterRestart, 'deleteEntryAddressMatchesGrant=' + c.deleteEntryAddressMatchesGrant].join(' | '));
  console.log('include_revoked:false listing length =', activeListingLength);
} finally {
  if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  rmSync(temp, { recursive: true, force: true });
}
