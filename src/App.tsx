import { useEffect, useRef, useState } from 'react';
import { Player, type MediaSource } from './Player';
import { createLocalSource, demoSource, parseRemoteSource } from './core/source';

export function App() {
  const [source, setSource] = useState<MediaSource | null>(null);
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState<'auto' | 'hls' | 'file'>('auto');
  const [message, setMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const ownedBlobRef = useRef<string | null>(null);
  useEffect(() => () => {
    if (ownedBlobRef.current) URL.revokeObjectURL(ownedBlobRef.current);
  }, []);

  function select(next: MediaSource | null) {
    if (ownedBlobRef.current && next?.url !== ownedBlobRef.current) {
      URL.revokeObjectURL(ownedBlobRef.current);
      ownedBlobRef.current = null;
    }
    setSource(next);
    setMessage('');
  }

  function chooseFile(file?: File) {
    if (!file) return;
    if (!file.type.startsWith('video/') && !/\.(mp4|webm|m4v|mov|mkv)$/i.test(file.name)) {
      setMessage('Choose a video file. Browser codec support varies by format.');
      return;
    }
    // Browser-managed object URLs support huge local files without copying
    // them into the JS heap or exposing Electron filesystem privileges.
    const blobUrl = URL.createObjectURL(file);
    const next = createLocalSource(blobUrl, file.name);
    select(next as MediaSource);
    ownedBlobRef.current = blobUrl;
  }

  function loadRemote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      select(parseRemoteSource(url, format) as MediaSource);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Invalid media source');
    }
  }

  return <div className="shell">
    <aside className="sidebar">
      <div className="logo"><span className="logo-symbol">H</span><span>Holochain<br/><strong>Video</strong></span></div>
      <div className="sidebar-label">SPRINT 02</div>
      <div className="nav-current">▶ &nbsp; Player laboratory</div>
      <div className="sidebar-note">Focused on reliable playback and streaming. Catalogue, payments and MoQ integration come later.</div>
      <div className="sidebar-bottom">WINDOWS + WEB<br/>VIDEO FIRST</div>
    </aside>
    <main className="content">
      <header className="topbar"><div><span className="eyebrow">Development workspace</span><h1>Video playback laboratory</h1></div>
        <span className="chip">Sprint 2 · VOD quality</span>
      </header>
      <section className="welcome">
        <div>
          <span className="eyebrow accent">VIDEO PLATFORM FOUNDATION</span>
          <h2>One player.<br/>Two platforms.</h2>
          <p>Test adaptive HLS, local resume, recovery and VOD packaging. The same video player runs in browsers and the Electron shell.</p>
          <div className="hero-actions">
            <button type="button" className="primary-button" onClick={() => select(demoSource('vod') as MediaSource)}>Play packaged HLS</button>
            <button type="button" className="secondary-button" onClick={() => select(demoSource('hls') as MediaSource)}>Play demo HLS</button>
            <button type="button" className="secondary-button" onClick={() => select(demoSource('mp4') as MediaSource)}>Play demo MP4</button>
            <button type="button" className="secondary-button" onClick={() => fileRef.current?.click()}>Open local video</button>
            <input ref={fileRef} type="file" accept="video/*,.mkv" className="visually-hidden" aria-label="Choose local video" onChange={e => {
              chooseFile(e.target.files?.[0]); e.target.value = '';
            }} />
          </div>
        </div>
        <div className="hero-art" aria-hidden="true"><span>▶</span><small>PLAYBACK<br/>SYSTEMS</small></div>
      </section>
      <div className="work-grid">
        <div className="main-column">
          <Player source={source} onClear={() => select(null)}/>
          <section className="source-panel">
            <div className="panel-heading"><h3>Load a stream</h3><span className="subtle">HTTPS HLS or MP4</span></div>
            <form onSubmit={loadRemote} className="source-form">
              <label className="visually-hidden" htmlFor="stream-url">Video URL</label>
              <input id="stream-url" type="url" value={url} onChange={e=>setUrl(e.target.value)}
                placeholder="https://example.com/video/master.m3u8" required />
              <label className="visually-hidden" htmlFor="stream-format">Video type</label>
              <select id="stream-format" value={format} onChange={e=>setFormat(e.target.value as typeof format)}>
                <option value="auto">Auto</option><option value="hls">HLS</option><option value="file">MP4 / file</option>
              </select>
              <button type="submit" className="primary-button">Load</button>
            </form>
            {message && <p role="alert" className="error-message">{message}</p>}
            <p className="hint">Run <code>npm run demo:vod</code> first to generate both the MP4 and packaged HLS demo files. External servers must permit CORS for HLS playback. HTTPS is required except localhost.</p>
          </section>
        </div>
        <aside className="side-column">
          <div className="side-card">
            <div className="indicator">01</div>
            <h3>What we're testing</h3>
            <ul><li>Seek and resume</li><li>Manual retry</li><li>HLS adaptive quality</li><li>Offline warning</li><li>Captions and local video</li><li>Measured playback metrics</li></ul>
          </div>
          <div className="side-card muted-card"><span className="eyebrow">AFTER BROWSER BASELINE</span><h3>MOQ live adapter</h3>
            <p>Keep on-demand HLS independent from the existing Holochain MOQ live transport until both paths have proven stable.</p>
          </div>
        </aside>
      </div>
      <footer className="site-footer">Holochain Video · Independent video development · No music application modifications</footer>
    </main>
  </div>;
}
