import { useEffect, useRef, useState } from 'react';
import { encodeHashToBase64 } from '@holochain/client';
import { buildCatalogueProposalInput, verifyQuarantineReceipt } from './core/catalogue-proposal';
import { catalogueZomeCall, closeVideoCatalogue, connectVideoCatalogue } from './core/catalogue-connection';
import { parseCatalogueAuthFile } from './core/catalogue-auth';
import { RightsReviewLab } from './RightsReviewLab';

type Receipt = {
  schema: string; id: string; title: string; creator: string; sha256: string;
  bytes: number; state: string; offerIntent: string; rightsBasis: string;
  exportPermissionClaimed: boolean; published: boolean; rightsVerified: boolean;
  transcodeStarted: boolean;
};
type ProposalItem = {
  action_hash: Uint8Array;
  proposal: {
    title: string; creator_display_name: string; publisher: string; status: string;
    source_sha256: string; rights_verified: boolean; publicly_playable: boolean;
  }
};
type LiveConnection = Awaited<ReturnType<typeof connectVideoCatalogue>>;

export function CatalogueLab() {
  const [port, setPort] = useState('65001');
  const [token, setToken] = useState('');
  const [connection, setConnection] = useState<LiveConnection | null>(null);
  const connected = useRef<LiveConnection | null>(null);
  const localAuth = useRef<ReturnType<typeof parseCatalogueAuthFile> | null>(null);
  const [authFileName, setAuthFileName] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [description, setDescription] = useState('');
  const [publicConsent, setPublicConsent] = useState(false);
  const [records, setRecords] = useState<ProposalItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('No Holochain App API connection');
  const [error, setError] = useState('');
  const [createdHash, setCreatedHash] = useState('');

  useEffect(() => () => {
    const c = connected.current;
    connected.current = null;
    if (c) void closeVideoCatalogue(c).catch(() => {});
  }, []);

  async function open() {
    if (busy || connected.current) return;
    setBusy(true); setError(''); setStatus('Connecting to local Holochain conductor…');
    try {
      // A file-imported token stays in the ref only; it is never put into the
      // input, because React mirrors a controlled value into the DOM attribute.
      const conn = await connectVideoCatalogue({
        port, token: token || localAuth.current?.token, authBundle: localAuth.current
      });
      connected.current = conn;
      setConnection(conn);
      setToken(''); // do not retain app auth token in component state
      localAuth.current=null;
      setStatus('Connected as ' + conn.agentB64 + (conn.signingVerified ? ' · signed call verified' : ''));
      await refresh(conn);
    } catch (e) {
      // Errors are classified in catalogue-connection and never carry raw
      // conductor text; still redact a typed token defensively.
      const reason=String(e instanceof Error ? e.message : e);
      setError(token ? reason.replaceAll(token, '[REDACTED]') : reason);
      setStatus('Not connected');
    } finally { setBusy(false); }
  }

  async function disconnect() {
    const c=connected.current;
    connected.current=null;
    setConnection(null); setRecords([]); setCreatedHash('');
    if (c) {
      try { await closeVideoCatalogue(c); } catch {}
    }
    setStatus('Disconnected');
  }

  async function refresh(conn = connection) {
    if (!conn) return;
    setError('');
    try {
      const result=await catalogueZomeCall(conn,'my_video_proposals',null);
      if (conn !== connected.current) return;
      setRecords(Array.isArray(result) ? result as ProposalItem[] : []);
    } catch(e) { setError('Unable to read agent proposals: ' + String(e instanceof Error ? e.message : e)); }
  }

  async function importLocalAuth(file?: File) {
    if (!file) return;
    try {
      if (file.size > 16 * 1024) throw new Error('Authentication file too large.');
      const bundle=parseCatalogueAuthFile(JSON.parse(await file.text()));
      localAuth.current=bundle;
      setPort(String(bundle.port));setToken('');
      setAuthFileName(file.name);
      setError('');setStatus('Private local signing grant loaded in page memory; connect to use it.');
    } catch (e) {
      localAuth.current=null;setAuthFileName('');
      setError('Invalid local auth file: '+String(e instanceof Error?e.message:e));
    }
  }

  async function importReceipt(file?: File) {
    if (!file) return;
    try {
      if (file.size > 64 * 1024) throw new Error('Receipt JSON exceeds 64 KiB.');
      const item = JSON.parse(await file.text());
      verifyQuarantineReceipt(item);
      setReceipt(item); setError(''); setCreatedHash(''); setPublicConsent(false);
      setStatus('Valid local quarantine receipt selected. Holochain does not verify this file.');
    } catch (e) {
      setReceipt(null);
      setError('Receipt import failed: ' + String(e instanceof Error ? e.message : e));
    }
  }

  async function submit() {
    if (!connection || !receipt || !publicConsent || busy) return;
    setBusy(true); setError(''); setCreatedHash('');
    try {
      const input = buildCatalogueProposalInput(receipt, description);
      const hash = await catalogueZomeCall(connection, 'submit_video_proposal', input);
      if (!connected.current) return;
      setCreatedHash(encodeHashToBase64(hash as Uint8Array));
      setStatus('Signed Holochain proposal created. Awaiting rights review; no video is public.');
      await refresh(connection);
    } catch(e) {
      setError('Holochain proposal rejected: ' + String(e instanceof Error ? e.message : e));
    } finally { setBusy(false); }
  }

  return <section className="studio catalogue-lab" aria-label="Holochain catalogue proposals">
    <div className="studio-intro">
      <span className="eyebrow accent">SPRINT 07 · REVIEWER GOVERNANCE</span>
      <h2>Holochain catalogue proposals</h2>
      <p>Connect to your own local Holochain 0.7 video_catalogue hApp.
        The conductor signs immutable proposal actions using your agent key.
        No fake publisher identity, public video URL or automatic paid offering is created.</p>
      <div className="studio-state">PUBLIC METADATA PROPOSAL · NOT RIGHTS REVIEWED · VIDEO NOT PLAYABLE</div>
    </div>
    <div className="studio-columns">
      <div className="studio-panel">
        <h3>1. Connect to an installed Holochain hApp</h3>
        <p className="subtle">Run a real Holochain 0.7 conductor, install the video_catalogue hApp and authorise an App API token for this app.
          The optional local credentials file is sensitive and stays in browser memory; never upload it to any online service. The browser never accesses the conductor Admin API.</p>
        <label className="studio-field">Import local dev authentication file (recommended)
          <input type="file" accept=".json,application/json" aria-label="Import local catalogue authentication file"
            disabled={!!connection} onChange={e=>{void importLocalAuth(e.target.files?.[0]);e.target.value='';}}/>
          <span className="subtle">{authFileName || 'Create with npm run catalogue:setup. Contains secret signing grant; never share.'}</span>
        </label>
        <label className="studio-field">Local App API port
          <input type="number" min="1024" max="65535" aria-label="App API port"
            value={port} onChange={e=>setPort(e.target.value)} disabled={!!connection}/>
        </label>
        <label className="studio-field">App-scoped authentication token (memory only)
          <input type="password" autoComplete="off" spellCheck={false} aria-label="App authentication token"
            value={token} onChange={e=>setToken(e.target.value)} disabled={!!connection}
            placeholder={authFileName ? 'Using token from imported private file (hidden)' : 'Base64 app-scoped token (or import private auth file)'}/>
        </label>
        <div className="studio-actions">
          {connection
            ? <button className="secondary-button" type="button" onClick={()=>{void disconnect();}}>Disconnect</button>
            : <button className="primary-button" type="button" disabled={busy} onClick={()=>{void open();}}>Connect to Holochain</button>}
          <button className="secondary-button" type="button" disabled={!connection || busy}
            onClick={()=>{void refresh();}}>Refresh my proposals</button>
        </div>
        <p className="hint" role="status">{status}</p>
        {connection && <p className="subtle">App: {connection.appId} · Agent: <code>{connection.agentB64}</code></p>}
        <h3>My agent-authored proposals</h3>
        {!records.length && <p className="subtle">No signed proposals found for this connected agent.</p>}
        {records.map((item,i)=><article className="catalogue-record" key={i}>
          <strong>{item.proposal.title}</strong>
          <p className="subtle">By {item.proposal.creator_display_name} · {item.proposal.status}</p>
          <p className="subtle">Rights verified: {String(item.proposal.rights_verified)} · Publicly playable: {String(item.proposal.publicly_playable)}</p>
          <code title="Signed entry action hash">{encodeHashToBase64(item.action_hash)}</code>
        </article>)}
      </div>
      <div className="studio-panel">
        <h3>2. Select an existing quarantine receipt</h3>
        <p className="subtle">Upload a legally permitted video in the Sprint 5 Creator Studio, then download its local receipt JSON.
          This file contains a source hash and self-declared rights, not your raw video.</p>
        <input type="file" accept=".json,application/json" aria-label="Import quarantine receipt JSON"
          onChange={e=>{void importReceipt(e.target.files?.[0]);e.target.value='';}}/>
        {receipt && <div className="catalogue-record">
          <strong>{receipt.title}</strong><p>{receipt.creator} · {receipt.state}</p>
          <p className="subtle">{receipt.bytes} bytes · SHA-256: <code>{receipt.sha256}</code></p>
          <p className="subtle">Rights: self-attested {receipt.rightsBasis} · {receipt.offerIntent}</p>
        </div>}
        <label className="studio-field">Public synopsis (optional, 500 characters max)
          <textarea aria-label="Public synopsis" value={description} maxLength={500}
            onChange={e=>setDescription(e.target.value)} rows={3}/>
        </label>
        <div className="studio-checks">
          <label><input type="checkbox" checked={publicConsent} onChange={e=>setPublicConsent(e.target.checked)}/>
            I understand that the title, creator display name, SHA-256, offer intention and synopsis will be part of publicly replicated Holochain metadata. The rights are not independently verified.</label>
        </div>
        <button className="primary-button" type="button"
          disabled={!connection || !receipt || !publicConsent || busy}
          onClick={()=>{void submit();}}>Create signed review proposal</button>
        {createdHash && <p role="status" className="catalogue-result">Signed proposal recorded: <code>{createdHash}</code></p>}
        {error && <p role="alert" className="error-message">{error}</p>}
        <p className="hint">The Holochain zome derives the publisher from the authenticated agent automatically.
          No full contracts, download URLs, raw video, purchase details or decryption keys are put on the DHT.
          Rights review and actual public video delivery require a later audited workflow.</p>
      </div>
    </div>
    <RightsReviewLab key={connection?.agentB64 ?? "disconnected"} connection={connection}/>
  </section>;
}
