#!/usr/bin/env node
// Developer/creator-side utility: package a locally owned source into aligned
// fMP4 HLS renditions. No uploads, DRM or entitlement handling are implied.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';

function argsMap(values) {
  const map = new Map();
  for (let i = 0; i < values.length; i += 2) {
    if (!['--input', '--output'].includes(values[i]) || !values[i + 1]) {
      throw new Error('Usage: npm run vod:package -- --input ./movie.mp4 --output ./public/vod-test');
    }
    map.set(values[i], values[i + 1]);
  }
  if (!map.has('--input') || !map.has('--output')) {
    throw new Error('Provide both --input (a local file) and --output (directory).');
  }
  return { input: resolve(map.get('--input')), output: resolve(map.get('--output')) };
}
function exec(binary, argv, timeout = 600000) {
  const r = spawnSync(binary, argv, { encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024 });
  if (r.error || r.status !== 0) {
    throw new Error(binary + ' failed: ' + (r.stderr || r.error?.message || 'unknown'));
  }
  return r.stdout;
}
function framerate(value) {
  const parts = String(value).split('/').map(Number);
  const fps = parts.length === 2 ? parts[0] / parts[1] : parts[0];
  if (!Number.isFinite(fps) || fps <= 0 || fps > 240) throw new Error('Invalid video frame rate');
  return fps;
}

const { input, output } = argsMap(process.argv.slice(2));
if (/^https?:\/\//i.test(input)) throw new Error('Remote input URLs are not supported');
const result = JSON.parse(exec('ffprobe', [
  '-v', 'error', '-show_streams', '-show_format', '-of', 'json', input
]));
const video = result.streams?.find(s => s.codec_type === 'video');
const hasAudio = !!result.streams?.some(s => s.codec_type === 'audio');
if (!video || !Number.isFinite(video.height) || video.height < 144) {
  throw new Error('Source requires a decodable video stream of at least 144px height.');
}
const fps = framerate(video.avg_frame_rate || video.r_frame_rate);
const ladder = [
  { height: 180, bitrate: 300000 },
  { height: 360, bitrate: 800000 },
  { height: 720, bitrate: 2600000 },
  { height: 1080, bitrate: 4800000 }
].filter(level => level.height <= video.height && (level.height >= 360 || video.height < 720));
if (!ladder.length) ladder.push({ height: Math.floor(video.height / 2) * 2, bitrate: 300000 });
const count = ladder.length;
mkdirSync(output, { recursive: true });
const split = '[0:v:0]split=' + count + ladder.map((_, i) => '[b' + i + ']').join('');
const filters = [split, ...ladder.map((level, i) =>
  '[b' + i + ']scale=w=-2:h=' + level.height + ':flags=lanczos,format=yuv420p[v' + i + ']'
)].join(';');
const cmd = ['-hide_banner', '-loglevel', 'error', '-y', '-i', input,
  '-filter_complex', filters];
for (let i = 0; i < count; i++) {
  cmd.push('-map', '[v' + i + ']');
  if (hasAudio) cmd.push('-map', '0:a:0');
}
cmd.push('-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
for (let i = 0; i < count; i++) {
  cmd.push('-b:v:' + i, String(ladder[i].bitrate),
    '-maxrate:v:' + i, String(Math.round(ladder[i].bitrate * 1.2)),
    '-bufsize:v:' + i, String(Math.round(ladder[i].bitrate * 2)));
}
if (hasAudio) cmd.push('-c:a', 'aac', '-b:a', '128k');
else cmd.push('-an');
cmd.push('-force_key_frames', 'expr:gte(t,n_forced*4)',
  '-g', String(Math.round(fps * 4)), '-keyint_min', String(Math.max(1, Math.round(fps * 2))),
  '-sc_threshold', '0', '-f', 'hls', '-hls_time', '4',
  '-hls_playlist_type', 'vod', '-hls_flags', 'independent_segments',
  '-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'init_%v.mp4',
  '-hls_segment_filename', join(output, 'rendition_%v_%05d.m4s'),
  '-master_pl_name', 'master.m3u8', '-var_stream_map',
  ladder.map((_, i) => 'v:' + i + (hasAudio ? ',a:' + i : '')).join(' '),
  join(output, 'rendition_%v.m3u8'));
exec('ffmpeg', cmd, 60 * 60 * 1000);
writeFileSync(join(output, 'package-metadata.json'), JSON.stringify({
  generator: 'holochain-video sprint-2', sourceName: basename(input),
  inputHeight: video.height, framesPerSecond: fps, segmentSeconds: 4,
  hasAudio, ladder, manifest: 'master.m3u8',
  note: 'Experimental VOD package; review content rights before distribution.'
}, null, 2) + '\n');
console.log('Created ' + count + ' HLS VOD renditions at ' + output);
