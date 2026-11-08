import { useCallback, useEffect, useRef, useState } from 'react';
import { checkMoqVideoSupport, MoqAv1Viewer } from './core/moq-decoder';
import { getMoqState, listMoqSessions, moqVideoSocketURL, startMoqWatch, stopMoqWatch } from './core/moq-client';

type LiveSession = {
  session_id: string;
  publisher: string;
  title: string | null;
  private: boolean;
  expires_at: number;
  source: string;
};
type AppState = {
  state: string;
  last_error?: string | null;
  last_error_kind?: string | null;
  watch?: {
    state: string;
    session_id: string | null;
    finished: boolean;
    reconnect_attempt?: number | null;
  } | null;
};
type LiveStatistics = {
  state: string; received: number; decoded: number; displayed: number;
  dropped: number; oldEpoch: number; decoderErrors: number;
  epoch: number; lastFrameAt: number | null; error: string | null;
};

const enabled = import.meta.env.DEV && import.meta.env.VITE_MOQ_BRIDGE === '1';

export function LiveLab() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<MoqAv1Viewer | null>(null);
  const ownsWatch = useRef(false);
  const stopPending = useRef(false);
  const mounted = useRef(true);
  const [support, setSupport] = useState<{ ok: boolean; reason: string } | null>(null);
  const [server, setServer] = useState<AppState | null>(null);
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('The MoQ bridge is a local development integration.');
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<LiveStatistics | null>(null);

  const stopLocalDecoder = useCallback(() => {
    viewer.current?.stop();
    viewer.current = null;
  }, []);

  const leave = useCallback(async () => {
    if (stopPending.current) return;
    stopPending.current = true;
    stopLocalDecoder();
    if (ownsWatch.current) {
      try {
        const state = await stopMoqWatch() as AppState;
        if (mounted.current) setServer(state);
      } catch (e) {
        if (mounted.current) setError(String(e instanceof Error ? e.message : e));
      } finally {
        ownsWatch.current = false;
      }
    }
    if (mounted.current) setNotice('Left the live video session.');
    stopPending.current = false;
  }, [stopLocalDecoder]);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const state = await getMoqState() as AppState;
      if (!mounted.current) return;
      setServer(state);
      if (ownsWatch.current && state.state === 'watching') {
        if (state.watch?.finished) {
          // The upstream Rust service is authoritative about session completion.
          // Its /watch/stop drains and returns the final outcome.
          void leave();
        } else if (!viewer.current && canvas.current) {
          const active = new MoqAv1Viewer({
            canvas: canvas.current,
            url: moqVideoSocketURL(),
            onUpdate: (s: LiveStatistics) => {
              if (mounted.current) setStats(s);
            },
            onClosed: () => { if (mounted.current) setNotice('Video socket closed; checking Rust watch state.'); }
          });
          viewer.current = active;
          active.start();
        }
      } else if (state.state !== 'watching') {
        stopLocalDecoder();
        ownsWatch.current = false;
      }
      const list = await listMoqSessions() as LiveSession[];
      if (mounted.current) setSessions(Array.isArray(list) ? list : []);
    } catch (e) {
      if (mounted.current) setError('MoQ development service unavailable: ' + String(e instanceof Error ? e.message : e));
    }
  }, [leave, stopLocalDecoder]);

  useEffect(() => {
    mounted.current = true;
    void checkMoqVideoSupport().then(result => { if (mounted.current) setSupport(result); });
    if (enabled) {
      void refresh();
      const interval = window.setInterval(() => { void refresh(); }, 2500);
      return () => {
        mounted.current = false;
        window.clearInterval(interval);
        stopLocalDecoder();
        if (ownsWatch.current && !stopPending.current) {
          ownsWatch.current = false;
          // Best effort only. Rust has its own abandoned-watch watchdog.
          void stopMoqWatch().catch(() => {});
        }
      };
    }
    return () => { mounted.current = false; stopLocalDecoder(); };
  }, [refresh, stopLocalDecoder]);

  async function join(session: LiveSession) {
    if (!enabled || busy || !support?.ok || ownsWatch.current || stopPending.current ||
        server?.state !== 'ready') return;
    setBusy(true);
    setError('');
    setNotice('Requesting this session from the local Holochain MoQ service…');
    try {
      const state = await startMoqWatch(session.session_id) as AppState;
      // Server decides authorization: discovery never means admission.
      if (state.state !== 'watching') throw new Error('MoQ service did not start watching.');
      ownsWatch.current = true;
      setServer(state);
      setNotice('Connected to MoQ watch controller; waiting for encoded AV1 frames.');
      await refresh();
    } catch (e) { setError(String(e instanceof Error ? e.message : e)); }
    finally { setBusy(false); }
  }

  const videoStatus = stats?.lastFrameAt && Date.now() - stats.lastFrameAt > 2500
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
    {error && <p className="error-message" role="alert">{error}</p>}
    <div className="live-grid">
      <div className="live-view">
        <div className="live-canvas-wrap">
          <canvas ref={canvas} width={1280} height={720} aria-label="MoQ live AV1 video frames" />
          <span className="live-badge">● LIVE LAB · VIDEO ONLY</span>
        </div>
        <div className="live-controls">
          <span role="status">{notice}</span>
          <button type="button" onClick={() => { void leave(); }} disabled={!ownsWatch.current || stopPending.current}>Leave live video</button>
        </div>
        <div className="diagnostics">
          <div><span>Decoder</span><strong>{videoStatus}</strong></div>
          <div><span>Epoch</span><strong>{stats?.epoch ?? '—'}</strong></div>
          <div><span>Frames received</span><strong>{stats?.received ?? 0}</strong></div>
          <div><span>Frames decoded</span><strong>{stats?.decoded ?? 0}</strong></div>
          <div><span>Frames displayed</span><strong>{stats?.displayed ?? 0}</strong></div>
          <div><span>Dropped / old epoch</span><strong>{stats?.dropped ?? 0} / {stats?.oldEpoch ?? 0}</strong></div>
        </div>
        <p className="hint">The current Holochain MOQ app-web bridge sends video only. Audio, production authentication and public-host support are not part of this sprint.</p>
      </div>
      <aside className="live-sessions">
        <div className="panel-heading">
          <h3>Discoverable live sessions</h3>
          <button type="button" className="text-button" onClick={() => { void refresh(); }}>Refresh</button>
        </div>
        {sessions.length === 0 && <p className="subtle">No live sessions detected. Publish a synthetic or screen session from the separate Holochain MOQ application.</p>}
        {sessions.map(session => <article className="live-session" key={session.session_id}>
          <h4>{session.title || 'Untitled live session'}</h4>
          <p className="subtle">{session.private ? 'Private · admission required' : 'Public'} · {String(session.source)}</p>
          <p className="subtle" title={session.publisher}>Publisher: {session.publisher.slice(0, 20)}…</p>
          <button type="button" className="primary-button" disabled={!enabled || !support?.ok || server?.state !== 'ready' || busy || ownsWatch.current || session.expires_at <= Date.now()} onClick={() => { void join(session); }}>
            Watch via MoQ
          </button>
        </article>)}
      </aside>
    </div>
  </section>;
}
