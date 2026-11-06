import { useEffect, useRef, useState } from 'react';
import { createCreatorDraft, validateCreatorDraft } from './core/creator-draft';
import { CreatorUploadLab } from './CreatorUploadLab';

type RightsBasis = 'original' | 'licensed';
type OfferIntent = 'free' | 'permanent-export' | 'rental' | 'subscription';

export function CreatorStudio() {
  const [file, setFile] = useState<File | null>(null);
  const [previewURL, setPreviewURL] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [resolution, setResolution] = useState('');
  const [title, setTitle] = useState('');
  const [creator, setCreator] = useState('');
  const [description, setDescription] = useState('');
  const [basis, setBasis] = useState<RightsBasis>('original');
  const [licenseRef, setLicenseRef] = useState('');
  const [offerIntent, setOfferIntent] = useState<OfferIntent>('free');
  const [confirmed, setConfirmed] = useState(false);
  const [streamPermission, setStreamPermission] = useState(false);
  const [transcodePermission, setTranscodePermission] = useState(false);
  const [exportPermission, setExportPermission] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDuration(null);
    setResolution('');
    if (!file) {
      setPreviewURL(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewURL(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function makeDraft() {
    return createCreatorDraft({
      title, creator, description, offerIntent,
      rights: {
        basis,
        licenseRef,
        confirmOwnershipOrLicense: confirmed,
        mayStream: streamPermission,
        mayTranscode: transcodePermission,
        mayExport: exportPermission
      }
    });
  }

  function exportDraft() {
    setError('');
    setNotice('');
    if (!file) { setError('Choose a local source video before exporting a draft.'); return; }
    try {
      const draft = makeDraft();
      const data = new Blob([JSON.stringify(draft, null, 2) + '\n'], { type: 'application/json' });
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'holochain-video-creator-draft.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Local draft downloaded. It contains metadata and rights assertions only—not the video.');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function importDraft(fileToImport?: File) {
    if (!fileToImport) return;
    try {
      if (fileToImport.size > 64 * 1024) throw new Error('Creator draft is too large.');
      const parsed = JSON.parse(await fileToImport.text());
      const draft = validateCreatorDraft(parsed);
      setTitle(draft.title);
      setCreator(draft.creator);
      setDescription(draft.description);
      setBasis(draft.rights.basis);
      setLicenseRef(draft.rights.licenseRef);
      setOfferIntent(draft.offerIntent);
      setConfirmed(draft.rights.confirmOwnershipOrLicense);
      setStreamPermission(draft.rights.mayStream);
      setTranscodePermission(draft.rights.mayTranscode);
      setExportPermission(draft.rights.mayExport);
      setError('');
      setNotice('Draft metadata imported; select the corresponding local source video separately.');
    } catch (e) {
      setNotice('');
      setError('Could not import draft: ' + String(e instanceof Error ? e.message : e));
    }
  }

  return <section className="studio" aria-label="Creator Studio">
    <header className="studio-intro">
      <span className="eyebrow accent">SPRINT 05 · INDEPENDENT CREATORS</span>
      <h2>Creator Studio</h2>
      <p>Preview locally, export an unpublished draft, and optionally transfer the source to
        a private local upload service when you explicitly enable it.</p>
      <div className="studio-state">DRAFT ONLY · UPLOAD OPT-IN · NOT PUBLISHED</div>
    </header>
    <div className="studio-columns">
      <div className="studio-panel">
        <h3>1. Choose and preview your video</h3>
        <p className="subtle">MP4 and WebM are recommended for browser previews. FFmpeg can inspect more formats during local preparation.</p>
        <label className="studio-file-label" htmlFor="creator-video">Choose local video</label>
        <input id="creator-video" type="file" accept="video/*,.mov,.mkv,.m4v"
          onChange={e => { setFile(e.target.files?.[0] ?? null); setError(''); setNotice(''); }} />
        {file && <p className="studio-file-details" data-testid="creator-file">
          {file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MiB
          {duration !== null ? ' · ' + duration.toFixed(1) + ' s' : ''}
          {resolution ? ' · ' + resolution : ''}
        </p>}
        <div className="studio-preview">
          {previewURL ?
            <video controls playsInline preload="metadata" src={previewURL}
              onLoadedMetadata={e => {
                const el = e.currentTarget;
                setDuration(Number.isFinite(el.duration) ? el.duration : null);
                setResolution(el.videoWidth + '×' + el.videoHeight);
              }}
              onError={() => setNotice('This format cannot be previewed here; FFprobe may still support it locally.')} /> :
            <div className="studio-empty">Select a source to see a browser-only video preview.</div>}
        </div>
        <p className="hint">Preview and metadata export are local-only. Video bytes leave the browser only if you explicitly enable and start the separate localhost upload laboratory.</p>
      </div>
      <div className="studio-panel">
        <h3>2. Describe the work</h3>
        <label className="studio-field">Video title <input aria-label="Video title" value={title} maxLength={160}
          onChange={e => setTitle(e.target.value)} placeholder="e.g. My first short film" /></label>
        <label className="studio-field">Creator / channel display name <input aria-label="Creator display name"
          value={creator} maxLength={100} onChange={e => setCreator(e.target.value)} placeholder="Creator name" /></label>
        <label className="studio-field">Description <textarea aria-label="Video description" value={description}
          maxLength={2000} rows={3} onChange={e => setDescription(e.target.value)}
          placeholder="What is this video about?" /></label>
        <h3>3. Confirm your rights</h3>
        <label className="studio-field">Content rights basis
          <select aria-label="Content rights basis" value={basis} onChange={e => setBasis(e.target.value as RightsBasis)}>
            <option value="original">I own or control the original work</option>
            <option value="licensed">I have written distribution permission</option>
          </select>
        </label>
        {basis === 'licensed' && <label className="studio-field">Non-sensitive licence reference
          <input aria-label="Licence reference" maxLength={240} value={licenseRef}
            onChange={e => setLicenseRef(e.target.value)} placeholder="e.g. contract reference" />
          <span className="subtle">Do not put confidential contract text or personal details here.</span>
        </label>}
        <div className="studio-checks">
          <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            I confirm that I have the rights to distribute this work.</label>
          <label><input type="checkbox" checked={streamPermission} onChange={e => setStreamPermission(e.target.checked)} />
            I may stream this work to viewers.</label>
          <label><input type="checkbox" checked={transcodePermission} onChange={e => setTranscodePermission(e.target.checked)} />
            I may transcode it into adaptive streaming formats.</label>
          <label><input type="checkbox" checked={exportPermission} onChange={e => setExportPermission(e.target.checked)} />
            My rights also permit buyers to receive an exportable offline file.</label>
        </div>
        <h3>4. Intended viewing model</h3>
        <label className="studio-field">Future availability
          <select aria-label="Intended offering" value={offerIntent} onChange={e => setOfferIntent(e.target.value as OfferIntent)}>
            <option value="free">Free viewing</option>
            <option value="permanent-export">Permanent purchase — exportable file</option>
            <option value="rental">Time-limited rental</option>
            <option value="subscription">Creator subscription</option>
          </select>
        </label>
        <p className="hint">These are planning labels, not active paid offers. Permanent purchase requires offline export permission.
          Creator assertions are not independent licence verification.</p>
        <div className="studio-actions">
          <button type="button" className="primary-button" onClick={exportDraft}>Download creator draft JSON</button>
          <button type="button" className="secondary-button" onClick={() => importRef.current?.click()}>Import draft JSON</button>
          <input ref={importRef} className="visually-hidden" type="file" accept=".json,application/json"
            aria-label="Import creator draft JSON" onChange={e => {
              void importDraft(e.target.files?.[0]);
              e.target.value = '';
            }} />
        </div>
        {error && <p className="error-message" role="alert">{error}</p>}
        {notice && <p className="playback-notice" role="status">{notice}</p>}
      </div>
    </div>
    <div className="studio-howto">
      <h3>5. Prepare the actual streaming package locally</h3>
      <p>Once you have exported your JSON draft, use the accompanying source file with FFmpeg. Example:</p>
      <pre>npm run creator:prepare -- --input /path/to/your-video.mp4 --draft ~/Downloads/holochain-video-creator-draft.json --output creator-packages/my-video</pre>
      <p className="hint">This creates an unpublished HLS package, poster and catalogue-draft.json outside the public directory.
        It does not upload, publish, create a purchase, or make a permanent-purchase download available.</p>
    </div>
    <CreatorUploadLab file={file} createDraft={makeDraft} />
  </section>;
}
