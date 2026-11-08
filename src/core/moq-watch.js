// Framework-free controller for one MoQ live-lab page. It owns the watch "attempt"
// lifecycle so that React stays a thin renderer and so every race can be unit tested:
//  * each start() is a distinct attempt with its own id, viewer and counters;
//  * every async result and viewer callback is checked against the current attempt, so
//    an old poll / old error / old viewer can never change the status of a newer watch;
//  * stop is idempotent per attempt.
import { describeWatchFailure, describeRequestFailure, redactForLog } from './moq-errors.js';

export const DEFAULT_NOTICE = 'The MoQ bridge is a local development integration.';
const NOTICE_BY_END = {
  session_ended: 'The publisher ended this stream.',
  left: 'Left the live video session.'
};

// Only counters that prove real frames arrived are worth labelling as the previous watch's.
const hadFrames = (stats) => Boolean(stats && (stats.received > 0 || stats.displayed > 0));

const initialSnapshot = () => ({
  server: null, sessions: [], error: null, notice: DEFAULT_NOTICE,
  busy: false, owns: false, leaving: false, stats: null, statsEnded: false
});

export class MoqWatchController {
  #attempt = null;
  #counter = 0;
  #listeners = new Set();

  /**
   * api: { state({token}), sessions(), begin(sessionId) -> {state, watchId, token},
   *        stop({watchId, token, keepalive}) -> state }
   * createViewer({ onUpdate, onClosed, token }) -> { start(), stop(clear?) }
   */
  constructor({ api, createViewer, clearCanvas = () => {}, logger = console, enabled = true }) {
    this.api = api; this.createViewer = createViewer; this.clearCanvas = clearCanvas;
    this.logger = logger; this.enabled = enabled;
    this.snapshot = initialSnapshot();
  }
  subscribe(fn) { this.#listeners.add(fn); return () => this.#listeners.delete(fn); }
  #set(patch) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const fn of this.#listeners) fn(this.snapshot);
  }
  get attemptId() { return this.#attempt?.id ?? null; }
  #current(attempt) { return this.#attempt === attempt; }
  #fail(failure, detail, attempt) {
    // Users get the mapped text; developers get a redacted one-line diagnostic.
    this.logger.warn?.(`[moq-lab] watch attempt ${attempt?.id ?? '-'} failed kind=${failure.kind} detail=${redactForLog(detail)}`);
    this.#set({ error: { kind: failure.kind, message: failure.message } });
  }

  async start(session) {
    if (!this.enabled || this.snapshot.busy || this.#attempt || this.snapshot.server?.state !== 'ready') return;
    const attempt = { id: ++this.#counter, sessionId: session.session_id, watchId: null, token: null, owned: false,
      viewer: null, stopped: false, stopPromise: null };
    this.#attempt = attempt;
    // A new attempt never inherits the previous attempt's picture, counters or error.
    this.clearCanvas();
    this.#set({ busy: true, error: null, stats: null, statsEnded: false, owns: false, leaving: false,
      notice: 'Requesting this session from the local Holochain MoQ service…' });
    try {
      const { state, watchId, token } = await this.api.begin(session.session_id);
      if (!this.#current(attempt)) return;
      if (state.state !== 'watching') throw Object.assign(new Error('MoQ service did not start watching.'), { status: 500 });
      if (!watchId || !token) throw Object.assign(new Error('MoQ service did not issue a watch token (a newer service is required).'), { status: 500 });
      attempt.watchId = watchId; attempt.token = token; attempt.owned = true;
      this.#set({ server: state, owns: true,
        notice: 'Connected to MoQ watch controller; waiting for encoded AV1 frames.' });
      await this.refresh();
    } catch (e) {
      if (!this.#current(attempt)) return;
      this.#attempt = null;
      this.#fail(describeRequestFailure(e), e?.message, attempt);
      this.#set({ notice: DEFAULT_NOTICE });
    } finally {
      if (this.#current(attempt) || this.#attempt === null) this.#set({ busy: false });
    }
  }

  async refresh() {
    if (!this.enabled) return;
    const attempt = this.#attempt;
    let state, sessions;
    try {
      // Our token on the poll is what tells the service this page still attends its watch.
      state = await this.api.state({ token: attempt?.owned && !attempt.stopped ? attempt.token : undefined });
      sessions = await this.api.sessions();
    } catch (e) {
      if (this.#attempt === attempt) {
        this.logger.warn?.(`[moq-lab] refresh failed: ${redactForLog(e?.message)}`);
        this.#set({ error: describeRequestFailure(e) });
      }
      return;
    }
    // The page may have started/ended an attempt while we awaited: drop stale state.
    if (this.#attempt !== attempt) return;
    // The service answered, so a transient "service unavailable" alert no longer applies.
    const recovered = this.snapshot.error?.kind === 'service_unavailable';
    this.#set({ server: state, sessions: Array.isArray(sessions) ? sessions : [], ...(recovered ? { error: null } : {}) });
    if (!attempt || !attempt.owned || attempt.stopped) return;   // not ours / still starting
    if (state.state !== 'watching' || state.watch?.watch_id !== attempt.watchId) {
      // The service no longer runs OUR watch. Do not stop whatever is running now.
      this.#endLocally(attempt, 'The watch ended.');
    } else if (state.watch?.finished) {
      void this.leave('server-finished', { watchState: state.watch.state });
    } else {
      if (state.watch?.state === 'reconnecting') this.#set({ notice: 'Stream interrupted; reconnecting…' });
      if (!attempt.viewer) this.#openViewer(attempt);
    }
  }

  #openViewer(attempt) {
    const viewer = this.createViewer({
      token: attempt.token,
      onUpdate: (stats) => { if (this.#current(attempt) && !attempt.stopped) this.#set({ stats }); },
      onClosed: () => {
        if (!this.#current(attempt) || attempt.stopped) return;
        // The socket closed (a restarted proxy, a network blip) but the watch may well be alive
        // and still ours: drop the dead viewer so the next refresh re-attaches a fresh socket
        // while the service reports the same watch (and stops if it reports it finished).
        attempt.viewer = null;
        this.#set({ notice: 'Video socket closed; checking Rust watch state.' });
        void this.refresh();
      }
    });
    attempt.viewer = viewer;
    viewer.start();
  }

  #endLocally(attempt, notice) {
    attempt.stopped = true;
    attempt.viewer?.stop(); attempt.viewer = null;
    this.clearCanvas();
    this.#attempt = null;
    this.#set({ owns: false, leaving: false, notice, statsEnded: hadFrames(this.snapshot.stats) });
  }

  /** Stops our own attempt only. Safe to call repeatedly. */
  leave(reason = 'user', { watchState, keepalive = false } = {}) {
    const attempt = this.#attempt;
    if (!attempt || !attempt.owned) return Promise.resolve();
    if (attempt.stopPromise) return attempt.stopPromise;
    attempt.stopped = true;
    attempt.viewer?.stop(); attempt.viewer = null;
    this.#set({ leaving: true, statsEnded: hadFrames(this.snapshot.stats) });
    attempt.stopPromise = (async () => {
      let retained = false;
      try {
        const state = await this.api.stop({ watchId: attempt.watchId, token: attempt.token, keepalive });
        if (!this.#current(attempt)) return;
        const patch = { server: state, notice: NOTICE_BY_END[state.last_notice] || NOTICE_BY_END.left };
        if (state.last_error || state.last_error_kind) {
          this.#fail(describeWatchFailure({ kind: state.last_error_kind, watchState }), state.last_error, attempt);
          patch.notice = DEFAULT_NOTICE;
        } else if (reason === 'server-finished' && (watchState === 'unauthorized' || watchState === 'expired')) {
          this.#fail(describeWatchFailure({ watchState }), watchState, attempt);
          patch.notice = DEFAULT_NOTICE;
        }
        if (reason === 'pagehide' && !patch.error && !state.last_error) {
          patch.notice = 'The watch stopped when you left this page. Start it again to resume.';
        }
        this.#set(patch);
      } catch (e) {
        if (!this.#current(attempt)) return;
        if (reason === 'pagehide' && e?.status !== 404 && e?.status !== 409) {
          // Best-effort stop did not arrive. Stay the owner of the (possibly still running)
          // watch so a restored page can reopen the viewer or let the user leave properly.
          this.logger.warn?.(`[moq-lab] pagehide stop not delivered: ${redactForLog(e?.message)}`);
          attempt.stopped = false; attempt.stopPromise = null; retained = true;
          this.#set({ leaving: false });
          return;
        }
        if (e?.status === 404 || e?.status === 409) { this.#set({ notice: NOTICE_BY_END.left }); }   // already ended / replaced
        else this.#fail(describeRequestFailure(e), e?.message, attempt);
      } finally {
        if (!retained && this.#current(attempt)) { this.clearCanvas(); this.#attempt = null; this.#set({ owns: false, leaving: false }); }
      }
    })();
    return attempt.stopPromise;
  }

  /**
   * Page lifecycle. `pagehide` (navigation, reload, tab/window close, bfcache entry) sends
   * ONE best-effort keepalive stop for the watch this page owns. Visibility changes are
   * deliberately ignored: a background tab is still watching. Registration is idempotent
   * and removable, so handlers never accumulate across attempts or re-mounts.
   */
  /** @returns {() => void} detach function */
  attach(win) {
    if (this.#detach) return this.#detach;
    const onHide = (event) => { void this.leave('pagehide', { keepalive: true }); void event; };
    const onShow = (event) => {
      if (!event?.persisted) return;     // a bfcache restore; a fresh load builds a new controller
      void this.refresh();
    };
    win.addEventListener('pagehide', onHide);
    win.addEventListener('pageshow', onShow);
    this.#detach = () => {
      win.removeEventListener('pagehide', onHide);
      win.removeEventListener('pageshow', onShow);
      this.#detach = null;
    };
    return this.#detach;
  }
  /** @type {null | (() => void)} */
  #detach = null;

  /** Unmount: stop the viewer and make one best-effort stop for our own watch. */
  dispose() {
    const attempt = this.#attempt;
    if (attempt && !attempt.stopped) attempt.viewer?.stop(false);
    void this.leave('dispose', { keepalive: true }).catch(() => {});
  }
}
