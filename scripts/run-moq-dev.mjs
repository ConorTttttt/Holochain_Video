// Cross-platform opt-in local-only Vite proxy for the upstream MOQ app-web.
// Not a production gateway or an authenticated service.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDevPort, DEFAULT_DEV_PORT } from './moq-dev-config.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const desktop = process.argv[2] === 'desktop';
let port;
try {
  port = parseDevPort(process.env.HOLO_MOQ_DEV_PORT);
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
if (desktop && port !== DEFAULT_DEV_PORT) {
  // Electron's main process and dev launcher intentionally pin 127.0.0.1:5173.
  console.error('HOLO_MOQ_DEV_PORT is not supported with the desktop shell; it only runs on 5173.');
  process.exit(2);
}
const entry = desktop
  ? join(root, 'scripts', 'dev-electron.mjs')
  : join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const args = desktop ? [entry] : [entry, '--host', '127.0.0.1', '--port', String(port), '--strictPort'];
const child = spawn(process.execPath, args, {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, HOLO_MOQ_DEV_BRIDGE: '1', VITE_MOQ_BRIDGE: '1', HOLO_MOQ_DEV_PORT: String(port) }
});
child.on('exit', (code) => { process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { if (!child.killed) child.kill(signal); });
}
