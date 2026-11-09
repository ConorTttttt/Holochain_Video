import { useEffect, useState } from 'react';
import { decodeHashFromBase64, encodeHashToBase64 } from '@holochain/client';
import { catalogueZomeCall, connectVideoCatalogue } from './core/catalogue-connection';
import { canReviewProposal, makeRightsReviewInput } from './core/rights-review';

type Connection = Awaited<ReturnType<typeof connectVideoCatalogue>>;
type Proposal = {
  action_hash: Uint8Array;
  proposal: {title:string;publisher:string;rights_verified:boolean;publicly_playable:boolean;status:string;source_sha256:string}
};
type Review = { action_hash: Uint8Array; review: {
  reviewer:string;finding:string;reason_code:string;status:string;grants_playback:boolean;
}};

export function RightsReviewLab({connection}:{connection: Connection|null}) {
  const [authority,setAuthority]=useState(false);
  const [reference,setReference]=useState('');
  const [proposal,setProposal]=useState<Proposal|null>(null);
  const [reviews,setReviews]=useState<Review[]>([]);
  const [finding,setFinding]=useState('needs_information');
  const [reason,setReason]=useState('needs_documents');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  useEffect(()=>{
    let disposed=false;
    setAuthority(false);setProposal(null);setReviews([]);setError('');setNotice('');
    if(connection){
      void catalogueZomeCall(connection,'my_reviewer_authority',null)
        .then((v: unknown)=>{if(!disposed)setAuthority(v===true);})
        .catch((e: unknown)=>{if(!disposed)setError('Cannot check reviewer authority: '+(e instanceof Error ? e.message : String(e)));});
    }
    return ()=>{disposed=true;};
  },[connection]);

  async function load() {
    if(!connection||busy)return;
    setBusy(true);setError('');setNotice('');setProposal(null);setReviews([]);
    try{
      const hash=decodeHashFromBase64(reference.trim());
      if(hash.length!==39)throw Error('Expected a valid Holochain action hash');
      const result=await catalogueZomeCall(connection,'get_video_proposal',hash) as Proposal|null;
      if(!result)throw Error('No valid catalogue proposal found at this action hash');
      setProposal(result);
      const found=await catalogueZomeCall(connection,'get_rights_reviews',hash);
      setReviews(Array.isArray(found)?found as Review[]:[]);
    }catch(e){setError(String(e instanceof Error?e.message:e));}
    finally{setBusy(false);}
  }

  async function submitReview(){
    if(!connection||!proposal||busy||!canReviewProposal(connection.agentB64,proposal.proposal,authority))return;
    setBusy(true);setError('');setNotice('');
    try{
      const input=makeRightsReviewInput(proposal.action_hash,finding,reason);
      await catalogueZomeCall(connection,'submit_rights_review',input);
      const found=await catalogueZomeCall(connection,'get_rights_reviews',proposal.action_hash);
      setReviews(Array.isArray(found)?found as Review[]:[]);
      setNotice('Independent review finding signed and recorded. No public delivery is authorised.');
    }catch(e){setError('Review rejected: '+String(e instanceof Error?e.message:e));}
    finally{setBusy(false);}
  }

  return <section className="studio-howto rights-review" aria-label="Independent rights review">
    <span className="eyebrow accent">SPRINT 07 · TRUSTED REVIEW</span>
    <h3>Independent rights review</h3>
    <p>Only agents pre-authorised in this DNA's immutable governance properties may write a finding.
      A creator cannot review their own proposal. A review never makes video playable or purchasable.</p>
    <p className="subtle" role="status">
      {connection ? (authority ? 'Connected agent is listed as a reviewer' : 'Connected agent has no reviewer authority (fail closed)') : 'Connect to a Holochain agent above to inspect reviews.'}
    </p>
    <label className="studio-field">Video proposal action hash
      <input aria-label="Review proposal action hash" type="text" value={reference}
        onChange={e=>setReference(e.target.value)}
        placeholder="uhCkk… Holochain action hash" />
    </label>
    <button type="button" className="secondary-button" disabled={!connection||busy||!reference.trim()} onClick={()=>{void load();}}>Inspect proposal and findings</button>
    {proposal&& <div className="catalogue-record">
      <strong>{proposal.proposal.title}</strong>
      <p>Publisher agent: <code>{proposal.proposal.publisher}</code></p>
      <p>Source SHA-256: <code>{proposal.proposal.source_sha256}</code></p>
      <p>Unreviewed proposal status: <strong>{proposal.proposal.status}</strong></p>
      <p>Publicly playable: <strong>{String(proposal.proposal.publicly_playable)}</strong></p>
    </div>}
    {proposal&& <div className="studio-columns">
      <div>
        <h3>Recorded independent findings</h3>
        {reviews.length===0&&<p className="subtle">No signed reviewer findings for this proposal.</p>}
        {reviews.map((r,i)=><article className="catalogue-record" key={i}>
          <strong>{r.review.finding}</strong>
          <p>Reason code: {r.review.reason_code}</p>
          <p>Reviewer: <code>{r.review.reviewer}</code></p>
          <p>Grants playback: {String(r.review.grants_playback)}</p>
          <code>{encodeHashToBase64(r.action_hash)}</code>
        </article>)}
      </div>
      <div>
        <h3>Record a finding</h3>
        <label className="studio-field">Review outcome
          <select aria-label="Review outcome" value={finding} onChange={e=>setFinding(e.target.value)}>
            <option value="needs_information">More information required</option>
            <option value="rejected">Rights evidence rejected</option>
            <option value="evidence_checked">Evidence reviewed (not a publication grant)</option>
          </select>
        </label>
        <label className="studio-field">Non-sensitive reason code
          <select aria-label="Review reason" value={reason} onChange={e=>setReason(e.target.value)}>
            <option value="needs_documents">Need supporting documentation</option>
            <option value="missing_rights">Missing distribution rights</option>
            <option value="original_evidence">Original creator evidence reviewed</option>
            <option value="licensed_evidence">Licence evidence reviewed</option>
            <option value="other">Other non-sensitive finding</option>
          </select>
        </label>
        <button type="button" className="primary-button" disabled={!canReviewProposal(connection?.agentB64??'',proposal.proposal,authority)||busy}
          onClick={()=>{void submitReview();}}>Record signed review finding</button>
      </div>
    </div>}
    {error&&<p role="alert" className="error-message">{error}</p>}
    {notice&&<p role="status" className="catalogue-result">{notice}</p>}
    <p className="hint">Do not enter private contracts, personal information, evidence documents, or signed media URLs here. Reviews can conflict; there is deliberately no automatic acceptance or public playback state transition.</p>
  </section>;
}
