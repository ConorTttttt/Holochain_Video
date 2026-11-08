import { useEffect, useMemo, useRef, useState } from 'react';
import { Video, VideoPlayer, VideoSkin } from '@videojs/react/video';
import { HlsJsVideo } from '@videojs/react/media/hlsjs-video';
import { PlaybackMetrics } from './core/qoe';
import { clearProgress, readProgress, saveProgress } from './core/progress';

export type MediaSource = {
  kind: 'file' | 'hls';
  url: string;
  name: string;
  origin: 'local' | 'demo' | 'remote';
  captions?: string;
  // Deliberately only assign to known, opaque catalogue/demo IDs. No URLs or paths.
  progressId?: string;
};

type Metrics = ReturnType<PlaybackMetrics['snapshot']>;

function durationLabel(value: number | undefined) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '—';
  const total = Math.floor(value);
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' +
    String(total % 60).padStart(2, '0');
}

export function Player({ source, onClear }: { source: MediaSource | null; onClear: () => void }) {
  if (!source) {
    return <section className="empty-player" aria-label="No video selected">
      <div className="empty-icon">▶</div>
      <h2>Your video player is ready</h2>
      <p>Try the packaged VOD fixture, choose a local file, or load an HTTPS HLS/MP4 stream.</p>
    </section>;
  }
  return <PlaybackSession key={source.url} source={source} onClear={onClear} />;
}

function PlaybackSession({ source, onClear }: { source: MediaSource; onClear: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const metrics = useMemo(() => new PlaybackMetrics(), []);
  const [snapshot, setSnapshot] = useState<Metrics>(() => metrics.snapshot(null));
  const [status, setStatus] = useState('Loading');
  const [diagnostics, setDiagnostics] = useState(true);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [notice, setNotice] = useState('');
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const lastSaveAt = useRef(0);
  const retryPosition = useRef<number | null>(null);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  function update() { setSnapshot(metrics.snapshot(videoRef.current)); }

  function persist() {
    const el = videoRef.current;
    if (source.progressId && el && !el.ended &&
        Number.isFinite(el.duration) && Number.isFinite(el.currentTime)) {
      saveProgress(source.progressId, el.currentTime, el.duration);
    }
  }

  function loadedMetadata() {
    setStatus('Ready');
    const el = videoRef.current;
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      const fromRetry = retryPosition.current;
      const fromStore = source.progressId ? readProgress(source.progressId, el.duration) : null;
      const position = fromRetry !== null ? fromRetry : fromStore;
      retryPosition.current = null;
      if (position !== null && position >= 3 && position < el.duration - 3) {
        try {
          el.currentTime = position;
          setNotice('Resumed from ' + durationLabel(position));
        } catch { setNotice('Unable to resume this source'); }
      }
    }
    update();
  }

  function retry() {
    const el = videoRef.current;
    retryPosition.current = el && Number.isFinite(el.currentTime) ? el.currentTime : null;
    persist();
    setNotice('Reloading source…');
    setStatus('Retrying');
    setReloadAttempt(attempt => attempt + 1);
  }

  function startOver() {
    if (source.progressId) clearProgress(source.progressId);
    retryPosition.current = null;
    const el = videoRef.current;
    if (el) {
      try { el.currentTime = 0; } catch { /* source not seekable */ }
    }
    setNotice('Started from the beginning');
    update();
  }

  async function copyDiagnostics() {
    // Never include full media URLs, query tokens, local paths or viewing history.
    try {
      await navigator.clipboard.writeText(JSON.stringify({
        kind: source.kind, origin: source.origin, status, online,
        ...metrics.snapshot(videoRef.current)
      }, null, 2));
      setNotice('Playback diagnostics copied');
    } catch { setNotice('Clipboard unavailable; diagnostics remain visible below'); }
  }

  const events = {
    onLoadStart: () => { metrics.loadStart(); setStatus('Loading'); update(); },
    onLoadedMetadata: loadedMetadata,
    onWaiting: () => { metrics.waiting(); setStatus('Buffering'); update(); },
    onPlaying: () => { metrics.playing(); setStatus('Playing'); update(); },
    onPause: () => { persist(); setStatus('Paused'); update(); },
    onSeeking: () => { metrics.seeking(); setStatus('Seeking'); update(); },
    onSeeked: () => { metrics.seeked(); update(); },
    onTimeUpdate: () => {
      if (Date.now() - lastSaveAt.current >= 5000) {
        persist();
        lastSaveAt.current = Date.now();
      }
      update();
    },
    onEnded: () => {
      if (source.progressId) clearProgress(source.progressId);
      setStatus('Ended'); setNotice('Video completed'); update();
    },
    onError: () => {
      const message = videoRef.current?.error?.message ||
        'Cannot play this video. Confirm the source URL, CORS, codecs and connection.';
      metrics.error(message); setStatus('Error'); update();
    }
  };

  return <section className="playback-session" aria-label="Video player">
    <div className="stage">
      <VideoPlayer title={source.name}>
        <VideoSkin className="video-skin">
          {source.kind === 'hls' ?
            <HlsJsVideo
              key={reloadAttempt} ref={videoRef}
              source={{ src: source.url, type: 'application/vnd.apple.mpegurl' }}
              playsInline preload="metadata" {...events}>
              {source.captions ? <track kind="subtitles" label="English" srcLang="en" src={source.captions} /> : null}
            </HlsJsVideo> :
            <Video key={reloadAttempt} ref={videoRef} src={source.url} playsInline preload="metadata" {...events}>
              {source.captions ? <track kind="subtitles" label="English" srcLang="en" src={source.captions} /> : null}
            </Video>
          }
        </VideoSkin>
      </VideoPlayer>
    </div>
    <div className="player-footer">
      <div>
        <span className="eyebrow">Now watching</span>
        <h2 title={source.name}>{source.name}</h2>
        <span className="subtle">{source.kind === 'hls'
          ? 'HLS adaptive stream · Quality: Auto by default (use player controls)'
          : 'Native video'} · {source.origin}</span>
      </div>
      <div className="footer-actions">
        <span className={'status ' + (status === 'Error' ? 'error' : '')}>{status}</span>
        <button type="button" className="text-button" onClick={retry}>Retry source</button>
        <button type="button" className="text-button" onClick={startOver}>Start over</button>
        <button type="button" className="text-button" onClick={() => setDiagnostics(!diagnostics)}>
          {diagnostics ? 'Hide' : 'Show'} diagnostics
        </button>
        <button type="button" className="text-button" onClick={onClear}>Close</button>
      </div>
    </div>
    {!online && <p className="connection-warning" role="status">Offline — reconnect and select Retry source to reload the stream.</p>}
    {notice && <p className="playback-notice" role="status">{notice}</p>}
    {diagnostics && <div className="diagnostics" aria-label="Playback diagnostics">
      <div><span>Time</span><strong>{durationLabel(snapshot.currentTime)} / {durationLabel(snapshot.duration)}</strong></div>
      <div><span>Startup</span><strong>{typeof snapshot.startupMs !== 'number' ? '—' : Math.round(snapshot.startupMs) + ' ms'}</strong></div>
      <div><span>Seek p95</span><strong>{typeof snapshot.seekP95Ms !== 'number' ? '—' : Math.round(snapshot.seekP95Ms) + ' ms'}</strong></div>
      <div><span>Stalls</span><strong>{snapshot.stalls} / {Math.round(snapshot.stallMs)} ms</strong></div>
      <div><span>Buffer</span><strong>{snapshot.bufferedAhead.toFixed(1)} s</strong></div>
      <div><span>Dropped frames</span><strong>{snapshot.droppedFrames ?? '—'}</strong></div>
      <button type="button" className="diagnostics-copy" onClick={copyDiagnostics}>Copy diagnostic snapshot</button>
      {snapshot.lastError && <p className="error-message" role="alert">{snapshot.lastError}</p>}
    </div>}
  </section>;
}
