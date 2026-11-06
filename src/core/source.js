// URL policy is intentionally narrow. Arbitrary external protocols must never
// reach Electron or the media element. Local files use browser blob URLs only.
export function parseRemoteSource(input, preferredKind = 'auto') {
  const value = String(input ?? '').trim();
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a full HTTPS media URL or a local development URL.');
  }
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback))) {
    throw new Error('Use HTTPS. HTTP is only allowed for localhost development.');
  }
  if (url.username || url.password) {
    throw new Error('Media URLs containing embedded credentials are not supported.');
  }
  if (!['auto', 'hls', 'file'].includes(preferredKind)) {
    throw new Error('Unknown source type.');
  }
  const isHls = preferredKind === 'hls' ||
    (preferredKind === 'auto' && /\.m3u8$/i.test(url.pathname));
  return {
    kind: isHls ? 'hls' : 'file',
    url: url.toString(),
    name: url.pathname.split('/').filter(Boolean).pop() || 'Remote video',
    captions: undefined,
    origin: 'remote'
  };
}

export function createLocalSource(blobUrl, filename) {
  if (typeof blobUrl !== 'string' || !blobUrl.startsWith('blob:')) {
    throw new Error('A local file must have a browser-generated blob URL.');
  }
  return {
    kind: 'file',
    url: blobUrl,
    name: String(filename || 'Local video'),
    origin: 'local',
    captions: undefined
  };
}

export function demoSource(kind) {
  if (kind === 'hls') {
    return { kind: 'hls', url: './demo/master.m3u8', name: 'Synthetic HLS demo', origin: 'demo', progressId: 'demo-hls', captions: './demo/captions.vtt' };
  }
  if (kind === 'mp4') {
    return { kind: 'file', url: './demo/demo.mp4', name: 'Synthetic MP4 demo', origin: 'demo', progressId: 'demo-mp4', captions: './demo/captions.vtt' };
  }
  if (kind === 'vod') {
    return { kind: 'hls', url: './vod-test/master.m3u8', name: 'Packaged HLS VOD demo', origin: 'demo', progressId: 'demo-vod', captions: undefined };
  }
  throw new Error('Unknown demo source');
}
