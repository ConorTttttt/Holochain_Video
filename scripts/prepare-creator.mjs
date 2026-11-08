#!/usr/bin/env node
// LOCAL creator preparation only: no publication, remote upload, entitlement,
// key issuance, sales or Holochain calls. Output is intentionally outside public/.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, promises as fsp } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCreatorDraft } from '../src/core/creator-draft.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--input', '--draft', '--output', '--captions'].includes(argv[i]) ||
        typeof argv[i + 1] !== 'string' || argv[i + 1].startsWith('--') || args[argv[i]]) {
      throw new Error('Usage: npm run creator:prepare -- --input <video> --draft <json> --output <new-directory> [--captions <vtt>]');
    }
    args[argv[i].slice(2)] = resolve(argv[i + 1]);
  }
  if (!args.input || !args.draft || !args.output) {
    throw new Error('Missing --input, --draft or --output.');
  }
  const publicDir = join(root, 'public');
  if (args.output === publicDir || args.output.startsWith(publicDir + sep)) {
    throw new Error('Refusing to put creator packages under public/: this would expose video without access control.');
  }
  if (args.input === args.output || args.draft === args.output) {
    throw new Error('Input/draft paths must differ from output directory.');
  }
  return args;
}
function run(binary, args, timeout = 600000) {
  const result = spawnSync(binary, args, { encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw new Error(binary + ' failed: ' + (result.stderr || result.error?.message || result.signal || 'unknown error'));
  }
  return result.stdout;
}
async function fileSha256(file) {
  const hash = createHash('sha256');
  for await (const data of createReadStream(file)) hash.update(data);
  return hash.digest('hex');
}
async function readDraft(file) {
  const info = await fsp.stat(file);
  if (!info.isFile() || info.size < 10 || info.size > 64 * 1024) {
    throw new Error('Creator draft JSON must be a local file of at most 64 KiB.');
  }
  let raw;
  try { raw = JSON.parse(await fsp.readFile(file, 'utf8')); }
  catch { throw new Error('Creator draft contains invalid JSON.'); }
  return validateCreatorDraft(raw);
}
async function inspectVideo(file) {
  const stats = await fsp.stat(file);
  if (!stats.isFile() || stats.size < 100) throw new Error('Source must be a real local video file.');
  const output = run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], 60000);
  let p;
  try { p = JSON.parse(output); } catch { throw new Error('FFprobe returned invalid JSON.'); }
  const video = p.streams?.find(s => s.codec_type === 'video');
  const audio = p.streams?.find(s => s.codec_type === 'audio');
  const duration = Number(p.format?.duration);
  if (!video || !Number.isInteger(video.width) || !Number.isInteger(video.height) ||
      video.width < 128 || video.height < 144 || !Number.isFinite(duration) || duration <= 0) {
    throw new Error('The file must contain a decodable video track with a finite positive duration.');
  }
  return {
    sizeBytes: stats.size,
    width: video.width,
    height: video.height,
    durationSeconds: Math.round(duration * 1000) / 1000,
    inputVideoCodec: String(video.codec_name || 'unknown'),
    inputAudioCodec: audio ? String(audio.codec_name || 'unknown') : null
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const draft = await readDraft(args.draft);
  const probe = await inspectVideo(args.input);
  // A package is a new immutable-ish local output. Never overwrite an existing
  // package; stage next to it so directory rename is atomic on the same volume.
  try { await fsp.lstat(args.output); throw new Error('Output already exists. Choose a new folder.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const sha = await fileSha256(args.input);
  await fsp.mkdir(dirname(args.output), { recursive: true });
  // Resolve the parent directory to reject symlink aliases into Vite-served public/.
  // Checking only the lexical --output path is insufficient: a symlink outside
  // public/ could otherwise publish private HLS assets unintentionally.
  const actualPublicDir = await fsp.realpath(join(root, 'public'));
  const actualOutputParent = await fsp.realpath(dirname(args.output));
  if (actualOutputParent === actualPublicDir || actualOutputParent.startsWith(actualPublicDir + sep)) {
    throw new Error('Refusing to put creator packages under public/: this would expose video without access control.');
  }
  const stage = await fsp.mkdtemp(join(dirname(args.output), '.holo-video-staging-'));
  try {
    await fsp.mkdir(join(stage, 'hls'));
    run(process.execPath, [
      join(root, 'scripts', 'package-vod.mjs'),
      '--input', args.input, '--output', join(stage, 'hls')
    ], 60 * 60 * 1000);

    // One generated poster is enough for the initial creator publication draft.
    // We do not alter the source and never embed private source paths in metadata.
    run('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-ss', String(Math.min(1, probe.durationSeconds / 2)),
      '-i', args.input,
      '-map', '0:v:0',
      '-frames:v', '1', '-vf', 'scale=640:-2:force_original_aspect_ratio=decrease',
      '-q:v', '4', join(stage, 'poster.jpg')
    ], 120000);

    let captions = null;
    if (args.captions) {
      const info = await fsp.stat(args.captions);
      if (!info.isFile() || info.size > 2 * 1024 * 1024 || info.size < 6) {
        throw new Error('WebVTT file must be between 6 bytes and 2 MiB.');
      }
      const content = await fsp.readFile(args.captions);
      if (!content.toString('utf8', 0, Math.min(12, content.length)).replace(/^\uFEFF/, '').startsWith('WEBVTT')) {
        throw new Error('Captions must be valid WebVTT text starting with WEBVTT.');
      }
      await fsp.copyFile(args.captions, join(stage, 'captions.vtt'));
      captions = 'captions.vtt';
    }

    const catalogue = {
      schema: 'holochain-video.creator-package.v1',
      id: randomUUID(),
      status: 'draft',
      verifiedRights: false,
      importedAt: new Date().toISOString(),
      title: draft.title,
      creator: draft.creator,
      description: draft.description,
      offerIntent: draft.offerIntent,
      rights: draft.rights,
      source: { ...probe, sha256: sha },
      media: {
        hls: 'hls/master.m3u8',
        poster: 'poster.jpg',
        captions,
        // No permanent purchase asset or protected rentals exist in Sprint 4.
        exportablePurchaseFile: null
      },
      notes: 'Local, unverified draft. No Holochain publication, commerce or entitlement.'
    };
    await fsp.writeFile(join(stage, 'catalogue-draft.json'), JSON.stringify(catalogue, null, 2) + '\n', { flag: 'wx' });
    await fsp.rename(stage, args.output);
    console.log('Creator package prepared locally: ' + args.output);
    console.log('Draft catalogue: ' + join(args.output, 'catalogue-draft.json'));
    console.log('Preview HLS: ' + join(args.output, 'hls', 'master.m3u8'));
    console.log('Status: UNPUBLISHED; rights assertions NOT verified.');
  } catch (error) {
    await fsp.rm(stage, { recursive: true, force: true });
    throw error;
  }
}

main().catch(error => {
  console.error('Creator preparation failed: ' + String(error?.message || error));
  process.exitCode = 1;
});
