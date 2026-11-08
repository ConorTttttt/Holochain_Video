const { app, BrowserWindow, session } = require('electron');
const http = require('node:http');
const { createReadStream, statSync } = require('node:fs');
const path = require('node:path');

const devURL = process.env.HOLO_VIDEO_DEV_URL || '';
const root = path.resolve(__dirname, '..', 'dist');
let originServer;
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.m4s': 'video/iso.segment',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.vtt': 'text/vtt; charset=utf-8'
};

// HLS requires a normal fetchable origin, not file://. Serve only the
// packaged dist directory on a random localhost port, including byte ranges.
function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400).end(); return; }
  if (pathname.includes('\0')) { res.writeHead(400).end(); return; }
  const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  let stat;
  try { stat = statSync(file); if (!stat.isFile()) throw new Error('not a file'); }
  catch { res.writeHead(404).end(); return; }
  const headers = {
    'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-store',
    'Accept-Ranges': 'bytes'
  };
  let start = 0, end = stat.size - 1, status = 200;
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (!match || (!match[1] && !match[2])) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }).end(); return;
    }
    if (!match[1]) {
      const suffix = Number(match[2]);
      if (!Number.isSafeInteger(suffix) || suffix <= 0) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }).end(); return;
      }
      start = Math.max(0, stat.size - suffix);
    } else {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }).end(); return;
    }
    status = 206;
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + stat.size;
  }
  headers['Content-Length'] = Math.max(0, end - start + 1);
  res.writeHead(status, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
}

function createWindow(origin) {
  const window = new BrowserWindow({
    width: 1460, height: 940, minWidth: 940, minHeight: 650,
    backgroundColor: '#0b111b', title: 'Holochain Video — Playback Lab',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, target) => {
    if (target !== window.webContents.getURL()) event.preventDefault();
  });
  window.loadURL(origin);
}

app.whenReady().then(async () => {
  let origin;
  if (devURL) {
    const url = new URL(devURL);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.port !== '5173') {
      throw new Error('Development server must use http://127.0.0.1:5173');
    }
    origin = devURL;
  } else {
    originServer = http.createServer(serveStatic);
    await new Promise((resolve, reject) => {
      originServer.once('error', reject);
      originServer.listen(0, '127.0.0.1', resolve);
    });
    origin = 'http://127.0.0.1:' + originServer.address().port + '/';
  }
  // Allow HTML fullscreen only for the trusted application origin.
  // All other permissions remain denied.
  const appOrigin = new URL(origin).origin;

  function allowFullscreen(contents, permission, requestingUrl) {
    if (permission !== 'fullscreen' || !contents || contents.isDestroyed()) {
      return false;
    }

    try {
      const currentOrigin = new URL(contents.getURL()).origin;

      if (currentOrigin !== appOrigin) {
        return false;
      }

      if (requestingUrl && new URL(requestingUrl).origin !== appOrigin) {
        return false;
      }

      return true;
    } catch {
      return false;
    }
  }

  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, callback, details) => {
      callback(
        allowFullscreen(contents, permission, details?.requestingUrl) &&
        details?.isMainFrame !== false
      );
    }
  );

  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, requestingOrigin, details) => {
      return (
        allowFullscreen(contents, permission, requestingOrigin) &&
        details?.isMainFrame !== false
      );
    }
  );

  createWindow(origin);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(origin);
  });
});
app.on('before-quit', () => { originServer?.close(); });
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
