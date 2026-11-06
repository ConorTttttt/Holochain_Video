import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Explicit, LOCAL DEVELOPMENT ONLY. The existing Rust app-web has an
// unauthenticated controller bound to loopback. Never ship this proxy as a
// production/public streaming endpoint. Keep Vite on 127.0.0.1:5173.
const moq = process.env.HOLO_MOQ_DEV_BRIDGE === '1';
const ingest = process.env.HOLO_INGEST_DEV_BRIDGE === '1';
const localOrigin = 'http://127.0.0.1:5173';
const localBridgeGuard = () => ({
  name: 'local-moq-guard',
  configureServer(server: import('vite').ViteDevServer) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/moq-lab/')) return next();
      if (req.headers.host !== '127.0.0.1:5173' ||
          (req.method !== 'GET' && req.headers.origin !== localOrigin)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Local MoQ bridge rejects this origin');
        return;
      }
      next();
    });
  }
});
const localIngestGuard = () => ({
  name: 'local-ingest-guard',
  configureServer(server: import('vite').ViteDevServer) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/ingest-lab/')) return next();
      const safe = ['GET','HEAD','OPTIONS'].includes(req.method || '');
      if (req.headers.host !== '127.0.0.1:5173' ||
          (req.headers.origin && req.headers.origin !== localOrigin) ||
          (!safe && req.headers.origin !== localOrigin)) {
        res.writeHead(403, { 'Content-Type':'text/plain' });
        res.end('Local Creator Studio origin required');
        return;
      }
      next();
    });
  }
});
export default defineConfig({
  base: './',
  plugins: [react(), ...(moq ? [localBridgeGuard()] : []), ...(ingest ? [localIngestGuard()] : [])],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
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
              if (req.headers.host !== '127.0.0.1:5173' ||
                  req.headers.origin !== localOrigin) {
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
  },
  build: { outDir: 'dist' }
});
