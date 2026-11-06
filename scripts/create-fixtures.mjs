// Locally generated synthetic demo video; no copyrighted demo media shipped.
// Requires a system FFmpeg with libx264 and AAC encoding.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, 'public', 'demo');
mkdirSync(out, { recursive: true });

function ffmpeg(args) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    stdio: 'inherit', timeout: 120000
  });
  if (result.error || result.status !== 0) {
    throw new Error('FFmpeg failed; ensure ffmpeg is installed with libx264 and AAC support.');
  }
}
ffmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
  '-t', '12', '-c:v', 'libx264', '-preset', 'veryfast',
  '-pix_fmt', 'yuv420p', '-g', '48', '-keyint_min', '48',
  '-sc_threshold', '0', '-c:a', 'aac', '-b:a', '96k',
  '-movflags', '+faststart', join(out, 'demo.mp4')
]);

ffmpeg([
  '-i', join(out, 'demo.mp4'),
  '-filter_complex', '[0:v]split=2[v0][v1];[v0]scale=640:360[out0];[v1]scale=320:180[out1]',
  '-map', '[out0]', '-map', '0:a:0', '-map', '[out1]', '-map', '0:a:0',
  '-c:v', 'libx264', '-preset', 'veryfast',
  '-b:v:0', '800k', '-b:v:1', '300k',
  '-g', '48', '-keyint_min', '48', '-sc_threshold', '0',
  '-c:a', 'aac', '-b:a:0', '96k', '-b:a:1', '64k',
  '-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod',
  '-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'init_%v.mp4',
  '-hls_segment_filename', join(out, 'v%v_seg_%03d.m4s'),
  '-master_pl_name', 'master.m3u8',
  '-var_stream_map', 'v:0,a:0 v:1,a:1',
  join(out, 'v%v.m3u8')
]);
writeFileSync(join(out, 'captions.vtt'),
  'WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nSynthetic Holochain Video playback test\n\n00:00:04.000 --> 00:00:09.000\nGenerated locally using FFmpeg\n');
console.log('Generated public/demo/demo.mp4 and adaptive public/demo/master.m3u8');
