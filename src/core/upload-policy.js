import { validateCreatorDraft } from './creator-draft.js';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
export const INGEST_HOST = '127.0.0.1:4785';
export const STUDIO_ORIGIN = 'http://127.0.0.1:5173';

export function acceptLocalRequest(method, host, origin) {
  if (host !== INGEST_HOST) return false;
  if (origin !== undefined && origin !== STUDIO_ORIGIN) return false;
  const safe = ['GET', 'HEAD', 'OPTIONS'].includes(method);
  return safe || origin === STUDIO_ORIGIN;
}

export function parseUploadMetadata(metadata, size, maxSize = MAX_UPLOAD_BYTES) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new Error('Upload metadata is required.');
  }
  if (!Number.isSafeInteger(size) || size < 1 || size > maxSize) {
    throw new Error('Upload length must be known and within the 2 GiB development limit.');
  }
  const keys = Object.keys(metadata).sort();
  if (keys.join(',') !== 'draft,filename,filetype') {
    throw new Error('Upload metadata must include only draft, filename and filetype.');
  }
  const filename = String(metadata.filename || '');
  if (!filename || filename.length > 160 || /[/\\\u0000-\u001f]/.test(filename)) {
    throw new Error('Invalid upload filename.');
  }
  const filetype = String(metadata.filetype || '');
  if (filetype.length > 120 || /[\r\n]/.test(filetype)) throw new Error('Invalid MIME type.');
  if (typeof metadata.draft !== 'string' || metadata.draft.length > 8192) {
    throw new Error('Creator draft metadata exceeds size limit.');
  }
  let parsed;
  try { parsed = JSON.parse(metadata.draft); }
  catch { throw new Error('Invalid creator draft JSON.'); }
  const draft = validateCreatorDraft(parsed);
  return { filename, filetype, draft };
}

export function validateUploadId(id) {
  return typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
}
