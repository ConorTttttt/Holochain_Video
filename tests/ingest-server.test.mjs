import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';

const home = mkdtempSync(join(tmpdir(), 'holo-ingest-test-'));
const origin = 'http://127.0.0.1:5173';
const base = 'http://127.0.0.1:4785';
let service;

async function healthy() {
  try { return (await fetch(base + '/health', { signal: AbortSignal.timeout(500) })).ok; }
  catch { return false; }
}
async function start() {
  // The service port is fixed. If a developer `npm run dev:ingest` is already
  // listening, the spawned child cannot bind and every request would silently
  // hit the REAL service (writing test uploads into the real quarantine store
  // and failing later with ENOENT in this test's temp raw/ directory).
  if (await healthy()) {
    throw new Error('Port 4785 is already served by another creator-ingest (e.g. npm run dev:ingest). Stop it before running test:ingest.');
  }
  service = spawn(process.execPath, ['server/creator-ingest.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, HOLO_VIDEO_UPLOAD_HOME: home },
    stdio: ['ignore','pipe','pipe']
  });
  let lastErr = '';
  service.stderr.on('data', data => lastErr += data.toString());
  for (let i = 0; i < 80; i++) {
    if (service.exitCode !== null) throw new Error('ingest exited: ' + lastErr);
    try {
      const r = await fetch(base + '/health', { signal: AbortSignal.timeout(500) });
      if (r.ok) return;
    } catch { /* waiting */ }
    await pause(100);
  }
  throw new Error('ingest service never started: ' + lastErr);
}
async function stop() {
  if (!service || service.exitCode !== null) return;
  const child = service;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => child.once('exit', resolve)),
    pause(3000).then(() => child.kill('SIGKILL'))
  ]);
  for (let i = 0; i < 30 && await healthy(); i++) await pause(100);
}
before(start);
after(async () => { await stop(); rmSync(home, { recursive:true, force:true }); });

const source = readFileSync('public/demo/demo.mp4');
const draft = readFileSync('tests/fixtures/creator-draft.json', 'utf8');
function headerMetadata(value = draft) {
  const data = { filename: 'synthetic.mp4', filetype: 'video/mp4', draft: value };
  return Object.entries(data).map(([key,v]) => key + ' ' + Buffer.from(v).toString('base64')).join(',');
}
function tusHeaders(extra={}) { return {'Origin': origin, 'Tus-Resumable':'1.0.0', ...extra}; }
async function createUpload(meta=headerMetadata(),size=source.length) {
  return fetch(base + '/uploads', { method:'POST',
    headers: tusHeaders({'Upload-Length':String(size),'Upload-Metadata':meta}) });
}
async function patch(id,offset,bytes) {
  return fetch(base+'/uploads/'+id,{
    method:'PATCH',
    headers:tusHeaders({'Content-Type':'application/offset+octet-stream','Upload-Offset':String(offset)}),
    body:bytes
  });
}
async function head(id) {return fetch(base+'/uploads/'+id,{method:'HEAD',headers:tusHeaders()});}

test('rejects cross-origin and missing-origin writes', async () => {
  const foreign = await fetch(base+'/uploads',{method:'POST',
    headers:{...tusHeaders({'Upload-Length':'123','Upload-Metadata':headerMetadata()}),Origin:'https://attacker.invalid'}});
  assert.equal(foreign.status,403);
  const missing = await fetch(base+'/uploads',{method:'POST',
    headers:{'Tus-Resumable':'1.0.0','Upload-Length':'123','Upload-Metadata':headerMetadata()}});
  assert.equal(missing.status,403);
});

test('invalid licence metadata and oversized uploads cannot be created', async () => {
  const bad = JSON.parse(draft);
  bad.rights.basis = 'licensed'; bad.rights.licenseRef = '';
  const invalid = await createUpload(headerMetadata(JSON.stringify(bad)),250);
  assert.equal(invalid.status,400);
  const tooLarge = await createUpload(headerMetadata(), 2 * 1024 * 1024 * 1024 + 1);
  assert.ok(tooLarge.status >= 400);
});

test('resumes exact bytes after interruption and service restart, then quarantines with SHA-256', {timeout:120000}, async () => {
  const created=await createUpload();
  assert.equal(created.status,201, await created.text());
  const url=created.headers.get('location');
  assert.ok(url && url.startsWith(origin+'/ingest-lab/uploads/'),url);
  const id=url.split('/').at(-1);
  assert.match(id,/^[0-9a-f]{32}$/);
  const one=Math.floor(source.length/3);
  const first=await patch(id,0,source.subarray(0,one));
  assert.equal(first.status,204,await first.text());
  assert.equal(Number((await head(id)).headers.get('upload-offset')),one);

  const wrong=await patch(id,0,source.subarray(one,2*one));
  assert.equal(wrong.status,409,'refuse stale writes');

  await stop();
  await start();
  assert.equal(Number((await head(id)).headers.get('upload-offset')),one,'offset persisted across restart');

  const final=await patch(id,one,source.subarray(one));
  assert.equal(final.status,204,await final.text());
  assert.equal(Number((await head(id)).headers.get('upload-offset')),source.length);
  const result=await fetch(base+'/receipts/'+id);
  assert.equal(result.status,200);
  const receipt=await result.json();
  assert.equal(receipt.state,'quarantined');
  assert.equal(receipt.published,false);
  assert.equal(receipt.rightsVerified,false);
  assert.equal(receipt.rightsBasis,'original');
  assert.equal(receipt.exportPermissionClaimed,false);
  assert.equal(receipt.transcodeStarted,false);
  assert.equal(receipt.bytes,source.length);
  assert.equal(receipt.sha256,createHash('sha256').update(source).digest('hex'));
  assert.equal(statSync(join(home,'raw',id)).size,source.length);
  assert.ok(!JSON.stringify(receipt).includes(home));
  assert.ok(!JSON.stringify(receipt).includes('/home/'));
});

test('refuses storage inside the Vite root including symlink aliases', () => {
  const rootDir = resolve('.');
  const alias = join(home, 'project-alias');
  symlinkSync(rootDir, alias, 'dir');
  for (const unsafeHome of [join(rootDir, 'creator-uploads-unsafe'), join(alias, 'creator-uploads-unsafe')]) {
    const r = spawnSync(process.execPath, ['server/creator-ingest.mjs'], {
      cwd: rootDir,
      env: { ...process.env, HOLO_VIDEO_UPLOAD_HOME: unsafeHome },
      encoding: 'utf8',
      timeout: 4000
    });
    assert.notEqual(r.status, 0, 'server must fail closed for unsafe storage');
    assert.match(r.stderr, /outside the Vite project root/);
  }
});

test('does not serve uploaded media bytes through the receipt endpoint', async () => {
  const r=await fetch(base+'/uploads/no-such-file');
  assert.notEqual(r.status,200);
  const missing=await fetch(base+'/receipts/'+'a'.repeat(32));
  assert.equal(missing.status,404);
});
