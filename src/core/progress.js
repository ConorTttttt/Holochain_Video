// This laboratory stores resume state only for explicitly assigned, opaque IDs.
// Never persist signed media URLs or local file paths to localStorage.
const PREFIX = 'holochain-video:resume:v1:';
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

function usable(id, storage) {
  return typeof id === 'string' && ID_PATTERN.test(id) && storage &&
    typeof storage.getItem === 'function';
}

export function saveProgress(id, seconds, duration, storage = globalThis.localStorage, now = Date.now()) {
  if (!usable(id, storage) || !Number.isFinite(seconds) || !Number.isFinite(duration) ||
      duration < 10 || seconds < 3 || seconds >= duration - 3) return false;
  try {
    storage.setItem(PREFIX + id, JSON.stringify({
      position: Math.floor(seconds),
      duration: Math.floor(duration),
      updatedAt: now
    }));
    return true;
  } catch { return false; }
}

export function readProgress(id, duration, storage = globalThis.localStorage, now = Date.now()) {
  if (!usable(id, storage) || !Number.isFinite(duration) || duration < 10) return null;
  try {
    const raw = storage.getItem(PREFIX + id);
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (!record || !Number.isFinite(record.updatedAt) || record.updatedAt > now ||
        now - record.updatedAt > MAX_AGE_MS || !Number.isFinite(record.position) ||
        record.position < 3 || record.position >= duration - 3 ||
        !Number.isFinite(record.duration) ||
        Math.abs(record.duration - duration) > Math.max(5, duration * .05)) {
      storage.removeItem(PREFIX + id);
      return null;
    }
    return record.position;
  } catch { return null; }
}

export function clearProgress(id, storage = globalThis.localStorage) {
  if (!usable(id, storage)) return;
  try { storage.removeItem(PREFIX + id); } catch { /* blocked storage */ }
}
