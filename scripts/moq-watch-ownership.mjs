// Per-watch ownership for the LOCAL MoQ dev bridge.
//
// The upstream Rust app-web exposes POST /api/watch/stop with no session identifier: it
// stops whatever watch is active, protected only by loopback Host/Origin checks. The bridge
// therefore only forwards a stop that proves it belongs to the watch it is stopping:
//   * POST /watch hands the starting page a random capability token (response header);
//   * a stop must present that token AND the session id, and Rust's active watch must
//     still be that session. Another viewer's watch (started elsewhere, or later) never
//     matches, and the token is never placed in a URL or logged.
// State is in memory only: a bridge restart forgets ownership, in which case the Rust
// abandonment watchdog is the cleanup path.
import { randomBytes, timingSafeEqual } from 'node:crypto';

const TOMBSTONES = 16;

function sameToken(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export class WatchOwnership {
  #issued = new Map();      // token -> Promise<sessionId|null> while the start is being committed
  #owned = new Map();       // token -> { sessionId, stopping }
  #released = [];           // recently released tokens (so duplicate stops are benign)
  constructor(newToken = () => randomBytes(24).toString('base64url')) { this.newToken = newToken; }

  /** Issue a token for a POST /watch in flight; `commit` is resolved by the caller. */
  issue(sessionIdPromise) {
    const token = this.newToken();
    this.#issued.set(token, Promise.resolve(sessionIdPromise).catch(() => null));
    return token;
  }
  /** Called once the start finished. `failed` drops the token. A new owned watch replaces older ones (Rust is a singleton). */
  async settle(token, failed) {
    const pending = this.#issued.get(token);
    this.#issued.delete(token);
    if (!pending) return;
    const sessionId = await pending;
    if (failed || !sessionId) return;
    this.#owned.clear();
    this.#owned.set(token, { sessionId, stopping: false });
  }

  /**
   * Decide whether a stop may be forwarded.
   * -> { ok:true, sessionId } | { ok:false, status, error }
   * `activeSessionId` is what Rust reports as the active watch right now (or null).
   */
  async authorizeStop({ token, sessionId }, activeSessionId) {
    if (typeof token !== 'string' || !token || typeof sessionId !== 'string' || !sessionId) {
      return { ok: false, status: 403, error: 'A watch token and session id are required to stop a watch.' };
    }
    // A start whose response is still being committed is awaited, never guessed.
    for (const [t, pending] of this.#issued) {
      if (sameToken(t, token)) { await pending; await this.settle(t, false); break; }
    }
    let record = null;
    for (const [t, r] of this.#owned) if (sameToken(t, token)) record = r;
    if (!record) {
      if (this.#released.some((t) => sameToken(t, token))) return { ok: false, status: 409, error: 'This watch was already stopped.' };
      return { ok: false, status: 403, error: 'This request does not own the active watch.' };
    }
    if (record.sessionId !== sessionId) return { ok: false, status: 403, error: 'This request does not own the active watch.' };
    if (activeSessionId !== record.sessionId) {
      this.release(token);
      return { ok: false, status: 409, error: 'The watch this page started is no longer active.' };
    }
    if (record.stopping) return { ok: false, status: 409, error: 'A stop for this watch is already in progress.' };
    record.stopping = true;
    return { ok: true, sessionId: record.sessionId };
  }
  /** Forward finished: success releases the token, failure allows a retry. */
  finishStop(token, succeeded) {
    if (succeeded) { this.release(token); return; }
    for (const [t, r] of this.#owned) if (sameToken(t, token)) r.stopping = false;
  }
  release(token) {
    for (const t of [...this.#owned.keys()]) if (sameToken(t, token)) { this.#owned.delete(t); this.#released.push(t); }
    if (this.#released.length > TOMBSTONES) this.#released.shift();
  }
}

export const TOKEN_HEADER = 'x-moq-watch-token';
export const SESSION_HEADER = 'x-moq-watch-session';
