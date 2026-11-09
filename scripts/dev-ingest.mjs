// Starts the local-only ingest service and Vite together. Never exposes either
// process to the LAN. Do not use this as a production upload gateway.
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const children = [];
const launch = (args, env = process.env) => {
  const child = spawn(process.execPath, args, {cwd: root, stdio:'inherit', env});
  children.push(child);
  return child;
};
const stop = () => {
  for (const child of children) if (!child.killed && child.exitCode === null) child.kill('SIGTERM');
};
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => { stop(); process.exit(0); });
// Refuse any existing listener before starting the service or sending requests.
await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', () => reject(new Error('Port 4785 is occupied; refusing to use an existing ingest service.')));
  probe.listen(4785, '127.0.0.1', () => probe.close(resolve));
});
const service = launch([join(root,'server/creator-ingest.mjs')]);
let healthy = false;
for (let i = 0; i < 75; i++) {
  if (service.exitCode !== null) break;
  try {
    const response = await fetch('http://127.0.0.1:4785/health', {signal:AbortSignal.timeout(500)});
    if (response.ok) { healthy = true; break; }
  } catch { /* wait for service startup */ }
  await pause(120);
}
if (!healthy) { stop(); throw new Error('The local upload service did not start. Is 4785 already in use?'); }
const vite = launch([join(root,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5173','--strictPort'],
  {...process.env, HOLO_MOQ_DEV_PORT:'5173', HOLO_INGEST_DEV_BRIDGE:'1', VITE_INGEST_BRIDGE:'1'});
vite.on('exit', code => { stop(); process.exitCode = code ?? 1; });
service.on('exit', code => {
  if (vite.exitCode === null) { stop(); process.exitCode = code ?? 1; }
});
