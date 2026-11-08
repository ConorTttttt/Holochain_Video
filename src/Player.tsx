import { useMemo, useRef, useState } from 'react';
import { Video, VideoPlayer, VideoSkin } from '@videojs/react/video';
import { HlsJsVideo } from '@videojs/react/media/hlsjs-video';
import { PlaybackMetrics } from './core/qoe';

export type MediaSource = {
  kind: 'file' | 'hls';
  url: string;
  name: string;
  origin: 'local' | 'demo' | 'remote';
  captions?: string;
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
      <p>Generate the demo assets, select a local file, or load an HTTPS HLS/MP4 URL.</p>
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
  const update = () => setSnapshot(metrics.snapshot(videoRef.current));

  const events = {
    onLoadStart: () => { metrics.loadStart(); setStatus('Loading'); update(); },
    onLoadedMetadata: () => { setStatus('Ready'); update(); },
    onWaiting: () => { metrics.waiting(); setStatus('Buffering'); update(); },
    onPlaying: () => { metrics.playing(); setStatus('Playing'); update(); },
    onPause: () => { setStatus('Paused'); update(); },
    onSeeking: () => { metrics.seeking(); setStatus('Seeking'); update(); },
    onSeeked: () => { metrics.seeked(); update(); },
    onTimeUpdate: () => { update(); },
    onEnded: () => { setStatus('Ended'); update(); },
    onError: () => {
      const message = videoRef.current?.error?.message || 'The media could not be played. Check the URL, codec and CORS settings.';
      metrics.error(message); setStatus('Error'); update();
    }
  };

  return <section className="playback-session" aria-label="Video player">
    <div className="stage">
      <VideoPlayer title={source.name}>
        <VideoSkin className="video-skin">
          {source.kind === 'hls' ?
            <HlsJsVideo ref={videoRef} src={source.url} playsInline preload="metadata" {...events} /> :
            <Video ref={videoRef} src={source.url} playsInline preload="metadata" {...events}>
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
        <span className="subtle">{source.kind === 'hls' ? 'HLS adaptive stream' : 'Native video'} · {source.origin}</span>
      </div>
      <div className="footer-actions">
        <span className={'status ' + (status === 'Error' ? 'error' : '')}>{status}</span>
        <button type="button" className="text-button" onClick={() => setDiagnostics(!diagnostics)}>
          {diagnostics ? 'Hide' : 'Show'} diagnostics
        </button>
        <button type="button" className="text-button" onClick={onClear}>Close</button>
      </div>
    </div>
    {diagnostics && <div className="diagnostics" aria-label="Playback diagnostics">
      <div><span>Time</span><strong>{durationLabel(snapshot.currentTime)} / {durationLabel(snapshot.duration)}</strong></div>
      <div><span>Startup</span><strong>{typeof snapshot.startupMs !== 'number' ? '—' : Math.round(snapshot.startupMs) + ' ms'}</strong></div>
      <div><span>Seek p95</span><strong>{typeof snapshot.seekP95Ms !== 'number' ? '—' : Math.round(snapshot.seekP95Ms) + ' ms'}</strong></div>
      <div><span>Stalls</span><strong>{snapshot.stalls} / {Math.round(snapshot.stallMs)} ms</strong></div>
      <div><span>Buffer</span><strong>{snapshot.bufferedAhead.toFixed(1)} s</strong></div>
      <div><span>Dropped frames</span><strong>{snapshot.droppedFrames ?? '—'}</strong></div>
      {snapshot.lastError && <p className="error-message" role="alert">{snapshot.lastError}</p>}
    </div>}
  </section>;
}
