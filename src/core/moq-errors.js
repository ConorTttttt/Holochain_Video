// Maps the Rust app-web's machine-readable failure classification to short,
// user-facing text. The raw server text is for the (redacted) developer log only:
// it can contain agent keys and internal transport detail.

export const WATCH_MESSAGES = Object.freeze({
  unauthorized: 'Access denied. You do not have permission to watch this stream.',
  publisher_unavailable: 'This stream is currently unavailable. Please try again later.',
  connection_failed: 'This stream is currently unavailable. Please try again later.',
  expired: 'This stream can no longer be joined because its join window has closed.',
  ended: 'This stream has ended.',
  not_found: 'This stream could not be found. It may have ended.',
  unknown: 'Playback failed. Please try again.'
});
export const SERVICE_UNAVAILABLE = 'The local MoQ service is unavailable. Check that it is running, then try again.';
export const BUSY_MESSAGE = 'Another watch or share is already active on the local MoQ service.';

// Rust `WatchView.state` values that already say why a finished watch failed.
const WATCH_STATE_KIND = { unauthorized: 'unauthorized', expired: 'expired' };

/** `kind` comes from `last_error_kind`; `watchState` is `state.watch.state` (fallback only). */
export function describeWatchFailure({ kind, watchState } = {}) {
  const k = WATCH_MESSAGES[kind] ? kind : (WATCH_STATE_KIND[watchState] || 'unknown');
  return { kind: k, message: WATCH_MESSAGES[k] };
}

/** A failed bridge request (network error, or HTTP error from the service). */
export function describeRequestFailure(error) {
  const status = error?.status;
  if (status === 409) return { kind: 'busy', message: BUSY_MESSAGE };
  if (status === undefined || status === 502 || status === 503 || status === 504) {
    return { kind: 'service_unavailable', message: SERVICE_UNAVAILABLE };
  }
  return { kind: 'request_failed', message: WATCH_MESSAGES.unknown };
}

/**
 * Developer-log hygiene: remove anything that looks like a Holochain key/hash or a
 * long opaque token before text reaches the console. Never log watch tokens at all.
 */
export function redactForLog(text) {
  return String(text ?? '')
    .replace(/\buhC[A-Za-z0-9_-]{20,}/g, '[agent]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .slice(0, 400);
}
