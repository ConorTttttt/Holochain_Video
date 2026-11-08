import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {
  parseDevPort, devOrigin, httpRequestAllowed, websocketAllowed, cspForPort
} from './scripts/moq-dev-config.mjs';

// Explicit, LOCAL DEVELOPMENT ONLY. The existing Rust app-web has an
// unauthenticated controller bound to loopback. Never ship this proxy as a
// production/public streaming endpoint. Vite stays on 127.0.0.1; the port is
// 5173 unless HOLO_MOQ_DEV_PORT selects another (validated, see moq-dev-config).
const moq = process.env.HOLO_MOQ_DEV_BRIDGE === '1';
const ingest = process.env.HOLO_INGEST_DEV_BRIDGE === '1';
const devPort: number = parseDevPort(process.env.HOLO_MOQ_DEV_PORT);
const localOrigin = devOrigin(devPort);
// Keeps the strict CSP (no wildcard) in step with the selected HMR port.
const cspPort = () => ({
  name: 'local-dev-csp-port',
  apply: 'serve' as const,
  transformIndexHtml: (html: string) => cspForPort(html, devPort)
});
// Watch ownership is enforced by the Rust service itself (scoped stop + bearer token); this
// bridge is only a same-origin proxy and keeps the Host / Origin / WebSocket checks.
const localBridgeGuard = () => ({
  name: 'local-moq-guard',
  configureServer(server: import('vite').ViteDevServer) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/moq-lab/')) return next();
      if (!httpRequestAllowed({ method: req.method, host: req.headers.host, origin: req.headers.origin }, devPort)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Local MoQ bridge rejects this origin');
        return;
      }
      next();
    });
  }
});
// This is an opt-in localhost *development* proxy, not a creator-authenticated API.
const localIngestGuard = () => ({
  name: 'local-ingest-guard',
  configureServer(server: import('vite').ViteDevServer) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/ingest-lab/')) return next();
      const safe = ['GET', 'HEAD', 'OPTIONS'].includes(req.method || '');
      const ingestOrigin = 'http://127.0.0.1:5173';
      if (req.headers.host !== '127.0.0.1:5173' ||
          (req.headers.origin && req.headers.origin !== ingestOrigin) ||
          (!safe && req.headers.origin !== ingestOrigin)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Local Creator Studio origin required');
        return;
      }
      next();
    });
  }
});
export default defineConfig({
  base: './',
  plugins: [react(), cspPort(), ...(moq ? [localBridgeGuard()] : []), ...(ingest ? [localIngestGuard()] : [])],
  server: {
    host: '127.0.0.1',
    port: devPort,
    strictPort: true,
    ...((moq || ingest) ? {
      proxy: {
        ...(moq ? {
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
      } : {}),
      ...(ingest ? {
        '/ingest-lab': {
          target: 'http://127.0.0.1:4785',
          changeOrigin: true,
          rewrite: (path: string) => path.replace(/^\/ingest-lab/, '')
        }
        } : {})
      }
    } : {})
  },
  build: { outDir: 'dist' }
});
