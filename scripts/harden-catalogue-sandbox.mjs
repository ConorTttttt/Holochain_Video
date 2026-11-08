#!/usr/bin/env node
// Opt-in hardening of the existing hc sandbox's Admin API allowed_origins.
// No new conductor, app or agent is created. Apply only while conductor is off.
import { promises as fs } from 'node:fs';
import { join, resolve } from 'node:path';
import { connect as connectTcp } from 'node:net';
import { pathToFileURL } from 'node:url';

export function restrictAdminOrigins(yaml, allowed = 'http://127.0.0.1:5173') {
  if (typeof yaml !== 'string' || !/^admin_interfaces:/m.test(yaml)) {
    throw new Error('No admin_interfaces section; do not modify this YAML.');
  }
  const lines = yaml.split('\n');
  const matches = lines.map((line, i) =>
    /^\s*allowed_origins:\s*['"]?\*['"]?\s*$/.test(line) ? i : -1).filter(i => i >= 0);
  // Reject unfamiliar config layouts or ambiguous files rather than touching
  // other interfaces. An hc-generated sandbox config normally has one Admin.
  if (matches.length !== 1) throw new Error('Expected exactly one wildcard allowed_origins; inspect the config manually.');
  const i = matches[0];
  const indentation = lines[i].match(/^\s*/)[0];
  lines[i] = indentation + "allowed_origins: '" + allowed + "'";
  return lines.join('\n');
}

async function portBusy(port) {
  return await new Promise(resolvePort => {
    const socket = connectTcp({ host:'127.0.0.1', port });
    socket.once('connect', () => { socket.destroy(); resolvePort(true); });
    socket.once('error', () => resolvePort(false));
    socket.setTimeout(750, () => { socket.destroy(); resolvePort(true); });
  });
}

export async function hardenSandbox({ sandbox, apply = false }) {
  const registry = join(resolve(sandbox), '.hc');
  const lines = (await fs.readFile(registry, 'utf8')).split(/\r?\n/).filter(Boolean);
  if (lines.length !== 1 || !lines[0].startsWith('/')) {
    throw new Error('Expected exactly one absolute sandbox config directory in .hc.');
  }
  const configPath = join(lines[0], 'conductor-config.yaml');
  const stat = await fs.lstat(configPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Conductor config must be an ordinary file.');
  const existing = await fs.readFile(configPath, 'utf8');
  const next = restrictAdminOrigins(existing);
  if (!apply) return { configPath, changed: false, preview: true };
  if (await portBusy(65000)) {
    throw new Error('Admin port 65000 is listening: stop the EXISTING sandbox conductor before applying.');
  }
  const backupPath = configPath + '.pre-admin-origin-hardening.bak';
  // Do not overwrite backups. Includes conductor settings: keep 0600.
  await fs.writeFile(backupPath, existing, { flag:'wx', mode:0o600 });
  const pending = configPath + '.admin-origin-update.tmp';
  try {
    await fs.writeFile(pending, next, { flag:'wx', mode:0o600 });
    await fs.chmod(pending, stat.mode & 0o777);
    await fs.rename(pending, configPath);
  } catch(e) {
    await fs.rm(pending, { force:true });
    throw e;
  }
  return { configPath, changed:true, backupPath };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  (async()=>{
    const argv = process.argv.slice(2);
    if (argv.length < 2 || argv[0] !== '--sandbox' ||
        argv.some(x => x.startsWith('--') && !['--sandbox','--apply'].includes(x)) ||
        argv.slice(2).some(x => x !== '--apply')) {
      throw new Error('Usage: npm run catalogue:admin-harden -- --sandbox ~/.local/share/holochain-video/catalogue-sandbox [--apply]');
    }
    const result = await hardenSandbox({ sandbox:argv[1], apply:argv.includes('--apply') });
    console.log(result.preview ? 'DRY RUN: existing Admin API wildcard can be restricted.' : 'Admin API origin restricted in conductor configuration.');
    console.log('Config:', result.configPath);
    if (result.backupPath) console.log('Private backup:',result.backupPath);
    console.log('Only http://127.0.0.1:5173 is allowed; Node admin tools use that Origin.');
    if (result.changed) console.log('Restart EXISTING sandbox from its directory. No app or agent reinstallation.');
  })().catch(e=>{console.error('Admin hardening failed:',e.message);process.exitCode=1;});
}
