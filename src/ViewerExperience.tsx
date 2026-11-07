import { useEffect, useState } from 'react';
import { Player, type MediaSource } from './Player';
import { readProgress } from './core/progress';
import { browseViewerFixtures, findViewerFixture, formatViewerDuration,
  listViewerFixtures, playableViewerSource } from './core/viewer-catalogue';
import { parseViewerHash, viewerHash } from './core/viewer-navigation';

type Route = { page: 'home' | 'explore' | 'detail' | 'watch'; id: string | null };
type Fixture = ReturnType<typeof listViewerFixtures>[number];
type Category = 'All' | 'Streaming' | 'MP4' | 'Captions';
const categories: Category[] = ['All', 'Streaming', 'MP4', 'Captions'];

function CardArt({ item, large = false }: { item: Fixture; large?: boolean }) {
  return <div className={'viewer-art art-' + item.artwork + (large ? ' viewer-art-large' : '')}
    aria-hidden="true">
    <div className="viewer-art-orbit" />
    <span className="viewer-art-glyph">▶</span>
    <span className="viewer-art-stamp">SYNTHETIC DEMO</span>
    <span className="viewer-art-duration">{formatViewerDuration(item.durationSeconds)}</span>
  </div>;
}

function VideoCard({ item, onOpen }: { item: Fixture; onOpen: (id: string) => void }) {
  const playback = playableViewerSource(item);
  // Local, opaque-only resume state. Never save media URLs or watch histories
  // to public Holochain records or a remote service.
  const position = playback?.progressId ? readProgress(playback.progressId, item.durationSeconds) : null;
  return <button type="button" className="viewer-card"
    aria-label={'View details: ' + item.title} onClick={() => onOpen(item.id)}>
    <CardArt item={item}/>
    <span className="viewer-card-body">
      <strong>{item.title}</strong>
      <span className="viewer-card-creator">{item.creator}</span>
      <span className="viewer-card-meta">{item.category} · {formatViewerDuration(item.durationSeconds)}</span>
      {position !== null && <span className="viewer-card-progress" aria-label={'Resume at ' + position + ' seconds'}>
        <span style={{width: Math.round(position / item.durationSeconds * 100) + '%'}} />
      </span>}
    </span>
  </button>;
}

export function ViewerExperience() {
  const [route, setRoute] = useState<Route>(() => parseViewerHash(window.location.hash));
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Category>('All');

  useEffect(() => {
    const update = () => setRoute(parseViewerHash(window.location.hash));
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    const heading = document.getElementById('viewer-heading');
    heading?.focus();
  }, [route.page, route.id]);

  function navigate(page: Route['page'], id: string | null = null) {
    const hash = viewerHash(page, id);
    if (window.location.hash === hash) setRoute(parseViewerHash(hash));
    else window.location.hash = hash;
    // Do not alter browser history outside normal hash navigation.
  }

  const featured = listViewerFixtures()[0];
  const selected = route.id ? findViewerFixture(route.id) : null;
  const source = selected ? playableViewerSource(selected) : null;
  const visible = browseViewerFixtures({query, filter});
  const headingTitle = route.page === 'home' ? 'Explore Holochain Video' :
    route.page === 'explore' ? 'Browse videos' :
    route.page === 'detail' ? 'Video details' : 'Now watching';

  return <div className="viewer-experience">
    <div className="viewer-head">
      <div>
        <span className="eyebrow accent">VIEWER EXPERIENCE · PREVIEW</span>
        <h2 id="viewer-heading" tabIndex={-1}>{headingTitle}</h2>
      </div>
      <span className="viewer-preview-pill">Synthetic demos only</span>
    </div>
    <nav className="viewer-tabs" aria-label="Viewer sections">
      <button type="button" aria-current={route.page === 'home' ? 'page' : undefined}
        onClick={() => navigate('home')}>Home</button>
      <button type="button" aria-current={route.page === 'explore' ? 'page' : undefined}
        onClick={() => navigate('explore')}>Explore</button>
    </nav>

    {route.page === 'home' && <>
      <section className="viewer-featured" aria-labelledby="viewer-featured-title">
        <div className="viewer-featured-copy">
          <span className="viewer-label">FEATURED TEST CLIP</span>
          <h3 id="viewer-featured-title">{featured.title}</h3>
          <p>{featured.description}</p>
          <div className="viewer-featured-actions">
            <button type="button" className="primary-button" aria-label="Watch demo" onClick={() => navigate('watch', featured.id)}>
              ▶ Watch demo
            </button>
            <button type="button" className="secondary-button" onClick={() => navigate('detail', featured.id)}>
              More details
            </button>
          </div>
          <p className="viewer-subnote">Generated locally with FFmpeg · No public creator titles</p>
        </div>
        <CardArt item={featured} large/>
      </section>
      <section aria-labelledby="viewer-collection-title" className="viewer-collection">
        <div className="viewer-section-heading">
          <div><span className="eyebrow">PLAYBACK SAMPLES</span>
            <h3 id="viewer-collection-title">Explore the demo collection</h3></div>
          <button type="button" className="viewer-text-link" onClick={() => navigate('explore')}>Browse all demos</button>
        </div>
        <div className="viewer-card-grid">{listViewerFixtures().map(item =>
          <VideoCard item={item} key={item.id} onOpen={id => navigate('detail', id)} />)}</div>
      </section>
      <p className="viewer-safety-note" role="note">
        <strong>Preview mode.</strong> These cards reference only generated test media.
        Uploaded creator videos remain quarantined, and Holochain review proposals are not public playable titles.
      </p>
    </>}

    {route.page === 'explore' && <>
      <section className="viewer-search-panel" aria-label="Search and filter demo videos">
        <label htmlFor="viewer-search">Search demo videos</label>
        <div className="viewer-search-row">
          <input id="viewer-search" type="search" value={query}
            placeholder="Search titles, formats or accessibility features"
            onChange={event => setQuery(event.target.value)} maxLength={120}/>
          {query && <button type="button" className="secondary-button" onClick={() => setQuery('')}>Clear search</button>}
        </div>
        <div className="viewer-filters" aria-label="Video categories">
          {categories.map(category =>
            <button type="button" key={category}
              aria-pressed={filter === category}
              onClick={() => setFilter(category)}>{category}</button>)}
        </div>
      </section>
      <div className="viewer-section-heading"><h3>Available test clips</h3>
        <span className="subtle" aria-live="polite">{visible.length} results</span></div>
      {visible.length ? <div className="viewer-card-grid">{visible.map(item =>
        <VideoCard item={item} key={item.id} onOpen={id => navigate('detail', id)}/>)}</div> :
        <div className="viewer-no-results" role="status">
          <h3>No matching demos</h3>
          <p>Try a different word or clear the category filter. This test catalogue only contains three synthetic samples.</p>
          <button type="button" className="secondary-button" onClick={() => {setQuery('');setFilter('All');}}>
            Reset filters
          </button>
        </div>}
    </>}

    {route.page === 'detail' && selected && <>
      <button type="button" className="viewer-text-link viewer-back" onClick={() => navigate('explore')}>← Back to Explore</button>
      <article className="viewer-detail" aria-labelledby="viewer-detail-title">
        <CardArt item={selected} large/>
        <div className="viewer-detail-copy">
          <span className="viewer-label">SYNTHETIC DEMO ASSET</span>
          <h3 id="viewer-detail-title">{selected.title}</h3>
          <p className="viewer-detail-creator">From {selected.creator}</p>
          <p>{selected.description}</p>
          <dl className="viewer-facts">
            <div><dt>Length</dt><dd>{formatViewerDuration(selected.durationSeconds)}</dd></div>
            <div><dt>Format</dt><dd>{selected.category}</dd></div>
            <div><dt>Availability</dt><dd>Local test playback only</dd></div>
            <div><dt>Purchase / rental</dt><dd>Not offered</dd></div>
          </dl>
          <div className="viewer-featured-actions">
            <button type="button" className="primary-button" aria-label="Watch demo" disabled={!source}
              onClick={() => navigate('watch', selected.id)}>▶ Watch demo</button>
          </div>
          <p className="viewer-subnote">This test entry is not a Holochain-published or rights-reviewed creator video.</p>
        </div>
      </article>
    </>}

    {route.page === 'watch' && selected && source && <>
      <button type="button" className="viewer-text-link viewer-back"
        onClick={() => navigate('detail', selected.id)}>← Back to video details</button>
      <div className="viewer-watch">
        <Player key={selected.id} source={source as MediaSource} onClear={() => navigate('detail', selected.id)}/>
        <div className="viewer-watch-info">
          <div><h3>{selected.title}</h3><p>{selected.creator}</p></div>
          <span className="viewer-preview-pill">Generated demo media</span>
        </div>
        <p className="viewer-subnote">The same tested Video.js player is used here and in the separate playback laboratory.</p>
      </div>
    </>}
  </div>;
}
