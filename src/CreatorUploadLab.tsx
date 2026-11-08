import { useEffect, useRef, useState } from 'react';
import { Upload } from 'tus-js-client';
import { MAX_UPLOAD_BYTES, validateUploadId } from './core/upload-policy';

type Receipt = {
  schema: string; id: string; state: string; bytes: number; sha256: string;
  title: string; creator: string; published: boolean; rightsVerified: boolean;
  offerIntent: string; rightsBasis: string; exportPermissionClaimed: boolean; transcodeStarted: boolean;
};
type Phase = 'idle' | 'connecting' | 'uploading' | 'paused' | 'verifying' | 'quarantined' | 'error';

const enabled = import.meta.env.DEV && import.meta.env.VITE_INGEST_BRIDGE === '1';

export function CreatorUploadLab({ file, createDraft }: {
  file: File | null; createDraft: () => unknown
}) {
  const active = useRef<Upload | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [serviceReady, setServiceReady] = useState(false);
  const [resuming, setResuming] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (enabled) {
      void fetch('/ingest-lab/health', { cache: 'no-store' })
        .then(r => r.ok ? r.json() : null)
        .then(v => { if (!cancelled) setServiceReady(v?.ready === true); })
        .catch(() => { if (!cancelled) setServiceReady(false); });
    }
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setPhase('idle'); setPercent(0); setError(''); setReceipt(null); setResuming(false);
    return () => {
      // Pause, never terminate: selecting the same file again allows tus to resume.
      const pending = active.current;
      active.current = null;
      if (pending) void pending.abort().catch(() => {});
    };
  }, [file]);

  async function fetchReceipt(url: string) {
    try {
      const id = new URL(url, window.location.origin).pathname.split('/').at(-1);
      if (!validateUploadId(id)) throw new Error('Unexpected upload identifier.');
      const response = await fetch('/ingest-lab/receipts/' + id, { cache:'no-store' });
      if (!response.ok) throw new Error('Upload reached storage but its receipt is unavailable.');
      const value = await response.json() as Receipt;
      if (value.id !== id || value.state !== 'quarantined' || value.published !== false) {
        throw new Error('Unexpected upload receipt state.');
      }
      setReceipt(value);
      setPhase('quarantined');
    } catch (e) {
      setPhase('error'); setError(String(e instanceof Error ? e.message : e));
    }
  }

  async function begin() {
    if (!enabled || !serviceReady || !file) return;
    if (active.current) { active.current.start(); setPhase('uploading'); return; }
    if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) {
      setError('Select a nonempty video smaller than 2 GiB.');
      return;
    }
    let draft;
    try { draft = createDraft(); }
    catch (e) { setError(String(e instanceof Error ? e.message : e)); return; }
    setError(''); setReceipt(null); setPercent(0); setResuming(false);
    setPhase('connecting');

    const candidate = new Upload(file, {
      endpoint: window.location.origin + '/ingest-lab/uploads',
      chunkSize: 2 * 1024 * 1024,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      removeFingerprintOnSuccess: true,
      metadata: {
        filename: file.name,
        filetype: file.type || 'application/octet-stream',
        draft: JSON.stringify(draft)
      },
      onProgress(bytesSent, bytesTotal) {
        setPhase('uploading');
        setPercent(bytesTotal ? Math.min(100, Math.floor(100 * bytesSent / bytesTotal)) : 0);
      },
      onError(failure) { setPhase('error'); setError(String(failure?.message || failure)); },
      onSuccess() {
        setPercent(100); setPhase('verifying');
        if (candidate.url) void fetchReceipt(candidate.url);
        else { setPhase('error'); setError('The upload completed without a receipt URL.'); }
      }
    });
    active.current = candidate;
    try {
      // A previously interrupted upload is resumed only when the SAME file is
      // selected by the user. tus performs a HEAD offset check before PATCH.
      const previous = await candidate.findPreviousUploads();
      if (active.current !== candidate) return;
      if (previous.length) {
        candidate.resumeFromPreviousUpload(previous[0]);
        setResuming(true);
      }
      candidate.start();
    } catch (e) {
      setPhase('error');
      setError('Unable to check previous uploads: ' + String(e instanceof Error ? e.message : e));
    }
  }

  function downloadReceipt() {
    if (!receipt) return;
    const json = JSON.stringify(receipt, null, 2) + '\n';
    const url = URL.createObjectURL(new Blob([json], {type:'application/json'}));
    const a = document.createElement('a'); a.href=url; a.download='holochain-video-quarantine-receipt.json';
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  async function pause() {
    if (!active.current) return;
    await active.current.abort();
    setPhase('paused');
  }

  return <section className="studio-howto ingest-panel" aria-label="Local resumable upload">
    <div className="panel-heading">
      <h3>6. Resumable upload laboratory</h3>
      <span className="subtle">Sprint 5 · local machine only</span>
    </div>
    <p>Send your selected video to a <strong>separate local-only service</strong> using the tus resumable upload protocol.
      The receiving directory is private and the file remains quarantined for later review.</p>
    {!enabled ?
      <p className="connection-warning">Disabled by default. Stop the normal dev server and run <code>npm run dev:ingest</code> to enable local uploading.</p> :
      !serviceReady ? <p className="connection-warning">Local upload service not responding on 127.0.0.1:4785.</p> :
      <div className="ingest-actions">
        <button type="button" className="primary-button" disabled={!file || ['uploading','connecting','verifying','quarantined'].includes(phase)}
          onClick={() => { void begin(); }}>{phase === 'paused' || phase === 'error' ? 'Resume / retry' : 'Upload to local quarantine'}</button>
        <button type="button" className="secondary-button" disabled={phase !== 'uploading'}
          onClick={() => { void pause(); }}>Pause upload</button>
        <span className="subtle" data-testid="ingest-phase">{phase} {resuming ? '· resumed' : ''}</span>
      </div>
    }
    {enabled && <div className="ingest-progress" aria-label="Upload progress">
      <div style={{width: percent + '%'}} />
    </div>}
    <p className="subtle">{percent}% uploaded</p>
    {error && <p className="error-message" role="alert">{error}</p>}
    {receipt && <div className="ingest-receipt" role="status">
      <strong>Upload received — held for review</strong>
      <p>{receipt.title} · {(receipt.bytes / (1024 * 1024)).toFixed(2)} MiB</p>
      <p>Server SHA-256: <code>{receipt.sha256}</code></p>
      <p><strong>Quarantined.</strong> Rights are unverified; no public playback, sale or Holochain publication has occurred.</p>
      <button type="button" className="secondary-button" onClick={downloadReceipt}>Download quarantine receipt JSON</button>
      <p className="hint">In Sprint 6, open Catalogue proposals to import this file and create a signed, unreviewed metadata proposal with a real Holochain agent.</p>
    </div>}
    <p className="hint">Pause and resume without re-uploading earlier bytes; after closing the page select the same file again to resume.
      This local service is not authenticated for public access, and upload success does not grant distribution rights.</p>
  </section>;
}
