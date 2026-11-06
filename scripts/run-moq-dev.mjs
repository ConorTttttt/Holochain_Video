// Cross-platform opt-in local-only Vite proxy for the upstream MOQ app-web.
// Not a production gateway or an authenticated service.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const desktop = process.argv[2] === 'desktop';
const entry = desktop
  ? join(root, 'scripts', 'dev-electron.mjs')
  : join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const args = desktop ? [entry] : [entry, '--host', '127.0.0.1', '--port', '5173', '--strictPort'];
const child = spawn(process.execPath, args, {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, HOLO_MOQ_DEV_BRIDGE: '1', VITE_MOQ_BRIDGE: '1' }
});
child.on('exit', (code) => { process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { if (!child.killed) child.kill(signal); });
}
