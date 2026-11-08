import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { checkMoqVideoSupport, MoqAv1Viewer } from './core/moq-decoder';
import { MoqWatchController } from './core/moq-watch';
import { beginMoqWatch, getMoqState, listMoqSessions, moqVideoSocketProtocols, moqVideoSocketURL, stopMoqWatch } from './core/moq-client';

type LiveSession = {
  session_id: string;
  publisher: string;
  title: string | null;
  private: boolean;
  expires_at: number;
  source: string;
};
type LiveStatistics = {
  state: string; received: number; decoded: number; displayed: number;
  dropped: number; oldEpoch: number; decoderErrors: number;
  epoch: number; lastFrameAt: number | null; error: string | null;
};

type ControllerSnapshot = {
  server: { state: string } | null;
  sessions: LiveSession[];
  error: { kind: string; message: string } | null;
  notice: string; busy: boolean; owns: boolean; leaving: boolean;
  stats: LiveStatistics | null; statsEnded: boolean;
};

const enabled = import.meta.env.DEV && import.meta.env.VITE_MOQ_BRIDGE === '1';

export function LiveLab() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [support, setSupport] = useState<{ ok: boolean; reason: string } | null>(null);
  const controller = useMemo(() => new MoqWatchController({
    enabled,
    api: {
      state: ({ token }: { token?: string } = {}) => getMoqState(undefined, { token }),
      sessions: () => listMoqSessions(),
      begin: (id: string) => beginMoqWatch(id),
      stop: ({ watchId, token, keepalive }: { watchId: string; token: string; keepalive?: boolean }) =>
        stopMoqWatch(undefined, { watchId, token, keepalive })
    },
    createViewer: ({ onUpdate, onClosed, token }: { onUpdate: (s: LiveStatistics) => void; onClosed: () => void; token: string }) =>
      new MoqAv1Viewer({
        canvas: canvas.current, url: moqVideoSocketURL(), onUpdate, onClosed,
        // The token rides in the socket sub-protocol so this socket counts as attending the watch.
        makeSocket: (url: string) => new WebSocket(url, moqVideoSocketProtocols(token))
      }),
    clearCanvas: () => {
      const el = canvas.current;
      el?.getContext('2d')?.clearRect(0, 0, el.width, el.height);
    }
  }), []);
  const view = useSyncExternalStore(
    useCallback((fn: () => void) => controller.subscribe(fn), [controller]),
    () => controller.snapshot
  ) as ControllerSnapshot;
  const { server, sessions, error, notice, busy, owns, leaving, stats, statsEnded } = view;

  useEffect(() => {
    void checkMoqVideoSupport().then(setSupport);
    if (!enabled) return;
    const detach = controller.attach(window);
    void controller.refresh();
    const interval = window.setInterval(() => { void controller.refresh(); }, 2500);
    return () => { window.clearInterval(interval); detach(); controller.dispose(); };
  }, [controller]);

  const videoStatus = !owns || leaving
    ? 'idle'
    : stats?.lastFrameAt && Date.now() - stats.lastFrameAt > 2500
      ? 'stalled (no recent displayed frames)'
      : stats?.state || 'idle';

  return <section className="live-lab" aria-label="MoQ live video laboratory">
    <div className="live-head">
      <div><span className="eyebrow accent">SPRINT 03 · LIVE VIDEO</span>
        <h2>Holochain MOQ live lab</h2>
        <p>Real Rust MoQ/QUIC transport → local Holochain MOQ browser service → WebSocket AV1 frames → Chromium WebCodecs canvas.</p>
      </div>
      <span className={'status ' + (server?.state === 'ready' || server?.state === 'watching' ? '' : 'error')}>
        {enabled ? (server?.state || 'bridge unavailable') : 'bridge disabled'}
      </span>
    </div>
    {!enabled && <div className="connection-warning">Live integration is deliberately disabled by default.
      Run <code>npm run dev:moq</code> after starting the local Holochain MOQ service.
      This is not a publicly accessible live streaming gateway.</div>}
    {support && !support.ok && <div className="connection-warning" role="alert">{support.reason}</div>}
    {error && <p className="error-message" role="alert" data-error-kind={error.kind}>{error.message}</p>}
    <div className="live-grid">
      <div className="live-view">
        <div className="live-canvas-wrap">
          <canvas ref={canvas} width={1280} height={720} aria-label="MoQ live AV1 video frames" />
          <span className="live-badge">● LIVE LAB · VIDEO ONLY</span>
        </div>
        <div className="live-controls">
          <span role="status">{notice}</span>
          <button type="button" onClick={() => { void controller.leave(); }} disabled={!owns || leaving}>Leave live video</button>
        </div>
        <div className="diagnostics">
          <div><span>Decoder</span><strong>{videoStatus}</strong></div>
          <div><span>Epoch</span><strong>{stats?.epoch ?? '—'}</strong></div>
          <div><span>Frames received</span><strong>{stats?.received ?? 0}</strong></div>
          <div><span>Frames decoded</span><strong>{stats?.decoded ?? 0}</strong></div>
          <div><span>Frames displayed</span><strong>{stats?.displayed ?? 0}</strong></div>
          <div><span>Dropped / old epoch</span><strong>{stats?.dropped ?? 0} / {stats?.oldEpoch ?? 0}</strong></div>
        </div>
        {statsEnded && !owns && <p className="hint" data-testid="stats-ended">Counters above are from the watch that just ended; they reset when you start a new one.</p>}
        <p className="hint">The current Holochain MOQ app-web bridge sends video only. Audio, production authentication and public-host support are not part of this sprint.</p>
      </div>
      <aside className="live-sessions">
        <div className="panel-heading">
          <h3>Discoverable live sessions</h3>
          <button type="button" className="text-button" onClick={() => { void controller.refresh(); }}>Refresh</button>
        </div>
        {sessions.length === 0 && <p className="subtle">No live sessions detected. Publish a synthetic or screen session from the separate Holochain MOQ application.</p>}
        {sessions.map(session => <article className="live-session" key={session.session_id}>
          <h4>{session.title || 'Untitled live session'}</h4>
          <p className="subtle">{session.private ? 'Private · admission required' : 'Public'} · {String(session.source)}</p>
          <p className="subtle" title={session.publisher}>Publisher: {session.publisher.slice(0, 20)}…</p>
          <button type="button" className="primary-button" disabled={!enabled || !support?.ok || server?.state !== 'ready' || busy || owns || session.expires_at <= Date.now()} onClick={() => { void controller.start(session); }}>
            Watch via MoQ
          </button>
        </article>)}
      </aside>
    </div>
  </section>;
}
