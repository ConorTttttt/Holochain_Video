// Strict, local-only routes. Unknown/unsupported video IDs never become URLs.
import { findViewerFixture } from './viewer-catalogue.js';

/**
 * @param {string} hash
 * @returns {{page:'home'|'explore'|'detail'|'watch', id:string|null}}
 */
export function parseViewerHash(hash) {
  const value = String(hash || '');
  if (value === '#/explore') return { page:'explore', id:null };
  if (value === '#/home' || value === '' || value === '#') return { page:'home', id:null };
  const match = /^#\/(video|watch)\/([a-z0-9-]{1,64})$/.exec(value);
  if (match && findViewerFixture(match[2])) {
    return { page:match[1] === 'video' ? 'detail' : 'watch', id:match[2] };
  }
  return { page:'home', id:null };
}

export function viewerHash(page, id) {
  if (page === 'home') return '#/home';
  if (page === 'explore') return '#/explore';
  if ((page === 'detail' || page === 'watch') && findViewerFixture(id)) {
    return '#/' + (page === 'detail' ? 'video' : 'watch') + '/' + id;
  }
  throw new Error('Invalid viewer navigation target.');
}
