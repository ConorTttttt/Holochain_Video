import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const options = { cwd: root, stdio: 'inherit' };
const vite = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5173', '--strictPort'], options);
let electron = null;
let exiting = false;
function stop() {
  if (exiting) return;
  exiting = true;
  if (electron && !electron.killed) electron.kill();
  if (!vite.killed) vite.kill();
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { stop(); process.exit(0); });
}

let ready = false;
for (let i = 0; i < 100; i++) {
  if (vite.exitCode !== null) break;
  try {
    const r = await fetch('http://127.0.0.1:5173/', { signal: AbortSignal.timeout(1000) });
    if (r.ok) { ready = true; break; }
  } catch { /* retry while Vite starts */ }
  await pause(150);
}
if (!ready) {
  stop();
  throw new Error('Vite did not start on localhost:5173');
}
electron = spawn(process.execPath, [join(root, 'node_modules/electron/cli.js'), '.'], {
  ...options, env: { ...process.env, HOLO_VIDEO_DEV_URL: 'http://127.0.0.1:5173' }
});
electron.on('exit', (code) => { stop(); process.exit(code ?? 0); });
