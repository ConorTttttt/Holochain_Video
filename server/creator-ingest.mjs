#!/usr/bin/env node
// Local development server only. It accepts untrusted file bytes; stores them
// outside public/; validates declarative rights and records a quarantine receipt.
// NO Holochain publication, authentication, transcode, malware scan or rights proof.
import { createServer } from 'node:http';
import { createReadStream, promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@tus/server';
import { FileStore } from '@tus/file-store';
import { acceptLocalRequest, INGEST_HOST, STUDIO_ORIGIN,
  MAX_UPLOAD_BYTES, parseUploadMetadata, validateUploadId } from '../src/core/upload-policy.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
// Deliberately OUTSIDE the Vite source tree. Vite's development static-file
// handler is not an access-control boundary, even for non-public/ paths.
const defaultDataDir = join(homedir(), '.local', 'share', 'holochain-video', 'creator-uploads');
const dataDir = resolve(process.env.HOLO_VIDEO_UPLOAD_HOME || defaultDataDir);
const publicDir = join(root, 'public');
const within = (parent, candidate) =>
  candidate === parent || candidate.startsWith(parent + sep);
await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
const [canonicalRoot, canonicalDataDir, canonicalPublicDir] = await Promise.all([
  fs.realpath(root),
  fs.realpath(dataDir),
  fs.realpath(publicDir).catch(error => {
    if (error.code === 'ENOENT') return publicDir;
    throw error;
  })
]);
if (within(canonicalRoot, canonicalDataDir) || within(canonicalPublicDir, canonicalDataDir)) {
  throw new Error('Upload storage must be outside the Vite project root and publicly served directory.');
}
const rawDir = join(dataDir, 'raw');
const receiptDir = join(dataDir, 'receipts');
await fs.mkdir(rawDir, { recursive: true, mode: 0o700 });
await fs.mkdir(receiptDir, { recursive: true, mode: 0o700 });
// Refuse existing raw/receipt symlinks that redirect back into Vite.
for (const dir of [rawDir, receiptDir]) {
  const realDir = await fs.realpath(dir);
  if (within(canonicalRoot, realDir) || within(canonicalPublicDir, realDir)) {
    throw new Error('Upload storage must be outside the Vite project root and publicly served directory.');
  }
}

async function hashFile(filename) {
  const hash = createHash('sha256');
  for await (const data of createReadStream(filename)) hash.update(data);
  return hash.digest('hex');
}
async function saveReceipt(id, receipt) {
  const final = join(receiptDir, id + '.json');
  const temp = join(receiptDir, '.' + id + '.tmp');
  await fs.writeFile(temp, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  await fs.rename(temp, final);
}
function respond(res, code, body) {
  const json = JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(json)
  });
  res.end(json);
}

const tus = new Server({
  path: '/uploads',
  datastore: new FileStore({ directory: rawDir }),
  maxSize: MAX_UPLOAD_BYTES,
  allowedOrigins: [STUDIO_ORIGIN],
  allowedCredentials: false,
  disableTerminationForFinishedUploads: true,
  // The Vite proxy has its own authority. Always return the UI-local URL,
  // never an unproxied port or a user-provided Host header.
  generateUrl(_req, { id }) {
    if (!validateUploadId(id)) throw new Error('Invalid generated upload ID.');
    return STUDIO_ORIGIN + '/ingest-lab/uploads/' + id;
  },
  async onUploadCreate(_req, upload) {
    try {
      const validated = parseUploadMetadata(upload.metadata, upload.size);
      return { metadata: {
        filename: validated.filename,
        filetype: validated.filetype,
        draft: JSON.stringify(validated.draft)
      }};
    } catch (error) {
      throw { status_code: 400, body: String(error?.message || error) };
    }
  },
  // OnUploadFinish is awaited before the completion response.
  async onUploadFinish(_req, upload) {
    if (!validateUploadId(upload.id)) throw { status_code: 400, body: 'Invalid upload ID' };
    const path = join(rawDir, upload.id);
    const stat = await fs.stat(path);
    if (stat.size !== upload.size) throw { status_code: 409, body: 'Incomplete file on disk' };
    const meta = parseUploadMetadata(upload.metadata, upload.size);
    const sha256 = await hashFile(path);
    await saveReceipt(upload.id, {
      schema: 'holochain-video.ingest-receipt.v1',
      id: upload.id, state: 'quarantined',
      bytes: stat.size, sha256,
      title: meta.draft.title, creator: meta.draft.creator,
      offerIntent: meta.draft.offerIntent,
      rightsBasis: meta.draft.rights.basis,
      exportPermissionClaimed: meta.draft.rights.mayExport,
      rightsVerified: false,
      published: false, transcodeStarted: false,
      processedAt: new Date().toISOString(),
      note: 'Local untrusted upload held for later validation; not published.'
    });
    return {};
  }
});

const http = createServer((req, res) => {
  const method = req.method || 'GET';
  if (!acceptLocalRequest(method, req.headers.host, req.headers.origin)) {
    respond(res, 403, { error: 'Local Studio origin and Host required.' });
    return;
  }
  let path;
  try { path = new URL(req.url || '/', 'http://' + INGEST_HOST).pathname; }
  catch { respond(res, 400, { error: 'Invalid route' }); return; }
  if (method === 'GET' && path === '/health') {
    respond(res, 200, { ready: true, service: 'creator-ingest-lab',
      maximumBytes: MAX_UPLOAD_BYTES, published: false });
    return;
  }
  if (method === 'GET' && /^\/receipts\/[0-9a-f]{32}$/.test(path)) {
    const id = path.split('/')[2];
    void fs.readFile(join(receiptDir, id + '.json'), 'utf8')
      .then(data => respond(res, 200, JSON.parse(data)))
      .catch(() => respond(res, 404, { error: 'Receipt not available (upload incomplete or unknown).' }));
    return;
  }
  if (path === '/uploads' || path.startsWith('/uploads/')) {
    void Promise.resolve(tus.handle(req, res)).catch(error => {
      console.error('tus request failed:', error?.message || error);
      if (!res.headersSent) respond(res, 500, { error: 'Upload service failure.' });
      else res.destroy();
    });
    return;
  }
  respond(res, 404, { error: 'Unknown local ingest endpoint.' });
});

await new Promise((resolveStart, rejectStart) => {
  http.once('error', rejectStart);
  http.listen(4785, '127.0.0.1', resolveStart);
});
console.log('Holochain Video private creator-ingest lab on http://127.0.0.1:4785');
console.log('Local-only, max 2 GiB per upload, rights UNVERIFIED, no publishing.');
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => http.close(() => process.exit(0)));
}
