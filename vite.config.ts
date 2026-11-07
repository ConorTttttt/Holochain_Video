import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {
  parseDevPort, devOrigin, httpRequestAllowed, websocketAllowed, cspForPort
} from './scripts/moq-dev-config.mjs';
import { WatchOwnership, TOKEN_HEADER, SESSION_HEADER } from './scripts/moq-watch-ownership.mjs';

// Explicit, LOCAL DEVELOPMENT ONLY. The existing Rust app-web has an
// unauthenticated controller bound to loopback. Never ship this proxy as a
// production/public streaming endpoint. Vite stays on 127.0.0.1; the port is
// 5173 unless HOLO_MOQ_DEV_PORT selects another (validated, see moq-dev-config).
const moq = process.env.HOLO_MOQ_DEV_BRIDGE === '1';
const devPort: number = parseDevPort(process.env.HOLO_MOQ_DEV_PORT);
const localOrigin = devOrigin(devPort);
// Keeps the strict CSP (no wildcard) in step with the selected HMR port.
const cspPort = () => ({
  name: 'local-dev-csp-port',
  apply: 'serve' as const,
  transformIndexHtml: (html: string) => cspForPort(html, devPort)
});
const RUST_STATE = 'http://127.0.0.1:4480/api/state';
const rustWatchSession = async (): Promise<string | null> => {
  const response = await fetch(RUST_STATE, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error('state ' + response.status);
  return (await response.json())?.watch?.session_id ?? null;
};
const json = (res: import('node:http').ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const localBridgeGuard = () => ({
  name: 'local-moq-guard',
  configureServer(server: import('vite').ViteDevServer) {
    const ownership = new WatchOwnership();
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/moq-lab/')) return next();
      if (!httpRequestAllowed({ method: req.method, host: req.headers.host, origin: req.headers.origin }, devPort)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Local MoQ bridge rejects this origin');
        return;
      }
      const path = req.url.split('?')[0];
      if (req.method === 'POST' && path === '/moq-lab/api/watch') {
        // Starting page receives a capability for THIS watch (header, same-origin only).
        let finished: (ok: boolean) => void = () => {};
        const sessionId = new Promise<string | null>((resolve) => { finished = (ok) => resolve(ok ? rustWatchSession().catch(() => null) : null); });
        const token = ownership.issue(sessionId);
        res.setHeader('X-Moq-Watch-Token', token);
        res.on('finish', () => { const ok = res.statusCode === 200; finished(ok); void ownership.settle(token, !ok); });
        return next();
      }
      if (req.method === 'POST' && path === '/moq-lab/api/watch/stop') {
        const token = String(req.headers[TOKEN_HEADER] ?? '');
        const sessionId = String(req.headers[SESSION_HEADER] ?? '');
        let active: string | null;
        try { active = await rustWatchSession(); }
        catch { return json(res, 502, { error: 'The MoQ service did not answer.' }); }
        const verdict = await ownership.authorizeStop({ token, sessionId }, active);
        if (!verdict.ok) return json(res, verdict.status ?? 403, { error: verdict.error });
        res.on('finish', () => ownership.finishStop(token, res.statusCode < 300));
        return next();
      }
      next();
    });
  }
});
export default defineConfig({
  base: './',
  plugins: [react(), cspPort(), ...(moq ? [localBridgeGuard()] : [])],
  server: {
    host: '127.0.0.1',
    port: devPort,
    strictPort: true,
    ...(moq ? {
      proxy: {
        '/moq-lab': {
          target: 'http://127.0.0.1:4480',
          changeOrigin: true,
          ws: true,
          rewrite: (path: string) => path.replace(/^\/moq-lab/, ''),
          // The upstream Rust HostPolicy rejects cross-origin controller
          // requests. Incoming requests are restricted to our dev origin;
          // forwarded Host + Origin must both identify the Rust localhost service.
          configure(proxy: any) {
            proxy.on('proxyReq', (forwarded: any, req: any) => {
              if (req.headers.origin === localOrigin) {
                forwarded.setHeader('Origin', 'http://127.0.0.1:4480');
              }
            });
            proxy.on('proxyReqWs', (forwarded: any, req: any, socket: any) => {
              if (!websocketAllowed({ host: req.headers.host, origin: req.headers.origin }, devPort)) {
                socket.destroy();
                return;
              }
              forwarded.setHeader('Origin', 'http://127.0.0.1:4480');
            });
          }
        }
      }
    } : {})
  },
  build: { outDir: 'dist' }
});
