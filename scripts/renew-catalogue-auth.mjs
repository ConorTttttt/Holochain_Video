#!/usr/bin/env node
// Renew ONLY the Holochain App API authentication token for an existing
// video_catalogue install. Does not create a new agent or grant. Developer only.
import { AdminWebsocket } from '@holochain/client';
import { promises as fs } from 'node:fs';
import { resolve } from 'node:path';
import { parseCatalogueAuthFile } from '../src/core/catalogue-auth.js';

const opts = {};
const allowed = new Set(['--admin','--input','--output']);
for (let i=0; i<process.argv.slice(2).length; i+=2) {
  const key = process.argv[2+i], value = process.argv[3+i];
  if (!allowed.has(key) || !value || opts[key]) {
    throw new Error('Usage: npm run catalogue:renew -- --admin 65000 --input .local-catalogue-auth.json --output .local-catalogue-auth-renewed.json');
  }
  opts[key] = value;
}
if (!opts['--admin'] || !opts['--input'] || !opts['--output']) throw new Error('Supply --admin, --input and --output.');
const adminPort = Number(opts['--admin']);
if (!Number.isInteger(adminPort) || adminPort < 1024 || adminPort > 65535) throw new Error('Invalid Admin API port.');
const input = resolve(opts['--input']), output = resolve(opts['--output']);
if (input === output) throw new Error('Never overwrite a signing grant; use a new output file.');
let client;
try {
  const stat = await fs.lstat(input);
  if (!stat.isFile() || stat.size > 16*1024 || (stat.mode & 0o077) !== 0) {
    throw new Error('Input must be a private regular file (mode 0600, <=16KiB).');
  }
  const original = JSON.parse(await fs.readFile(input,'utf8'));
  parseCatalogueAuthFile(original); // validates agent/cell credential envelope
  // Never issue an admin token merely to overwrite an existing file.
  try { await fs.lstat(output); throw new Error('Output exists: choose a new file.'); }
  catch(error) { if(error.code !== 'ENOENT') throw error; }
  client = await AdminWebsocket.connect({
    url:new URL('ws://127.0.0.1:'+adminPort),
    wsClientOptions:{origin:'http://127.0.0.1:5173'}
  });
  const issued=await client.issueAppAuthenticationToken({
    installed_app_id:'video_catalogue', expiry_seconds:3600, single_use:false
  });
  const refreshed={...original,token:issued.token};
  parseCatalogueAuthFile(refreshed);
  await fs.writeFile(output,JSON.stringify(refreshed,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log('Renewed one-hour app token for existing video_catalogue install.');
  console.log('Import the private authentication file at: '+output);
  console.log('No new agent, DNA installation, or signing grant was created.');
} catch(error) {
  console.error('Catalogue token renewal failed: '+String(error?.message||error));
  process.exitCode=1;
} finally {
  try { await client?.client?.close(); } catch {}
}
