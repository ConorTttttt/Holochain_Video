//! Small, real Holochain 0.7 agent-bound proposal API.
//! No public catalog listing, approved publication or media serving exists.
//! The source-chain action is signed by the conductor/agent; callers cannot
//! choose someone else's publisher key.

use hdk::prelude::*;
use serde::{Deserialize, Serialize};
use video_catalogue_integrity::{validate_fields, validate_review_fields, reviewer_allowed, EntryTypes, LinkTypes, RightsReview, VideoProposal, REVIEW_SCHEMA};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct SubmitVideoProposalInput {
    pub title: String,
    pub creator_display_name: String,
    pub description: String,
    pub source_sha256: String,
    pub source_bytes: u64,
    pub rights_basis: String,
    pub export_permission_claimed: bool,
    pub offer_intent: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ProposalResult {
    pub action_hash: ActionHash,
    pub proposal: VideoProposal,
}

#[hdk_extern]
pub fn my_agent_key(_: ()) -> ExternResult<AgentPubKey> {
    Ok(agent_info()?.agent_initial_pubkey)
}

#[hdk_extern]
pub fn submit_video_proposal(input: SubmitVideoProposalInput) -> ExternResult<ActionHash> {
    let me = agent_info()?.agent_initial_pubkey;
    // Explicitly derive from real signed caller; no publisher parameter.
    let proposal = VideoProposal {
        schema: "holochain-video.catalogue-proposal.v1".into(),
        publisher: me.to_string(),
        title: input.title,
        creator_display_name: input.creator_display_name,
        description: input.description,
        source_sha256: input.source_sha256,
        source_bytes: input.source_bytes,
        rights_basis: input.rights_basis,
        export_permission_claimed: input.export_permission_claimed,
        offer_intent: input.offer_intent,
        status: "awaiting_review".into(),
        rights_verified: false,
        publicly_playable: false,
    };
    validate_fields(&proposal).map_err(|reason| {
        wasm_error!(WasmErrorInner::Guest(format!("Proposal rejected: {reason}")))
    })?;
    let hash = create_entry(EntryTypes::VideoProposal(proposal))?;
    create_link(me, hash.clone(), LinkTypes::PublisherToProposal, ())?;
    Ok(hash)
}

fn fetch_proposal(hash: ActionHash) -> ExternResult<Option<ProposalResult>> {
    let Some(record) = get(hash.clone(), GetOptions::default())? else {
        return Ok(None);
    };
    let author = record.action().author().clone();
    let proposal: Option<VideoProposal> = record.entry().to_app_option()
        .map_err(|e| wasm_error!(WasmErrorInner::Guest(e.to_string())))?;
    Ok(proposal.filter(|p| p.publisher == author.to_string() && 
        validate_fields(p).is_ok()).map(|proposal| ProposalResult {
            action_hash: hash, proposal
        }))
}

#[hdk_extern]
pub fn get_video_proposal(hash: ActionHash) -> ExternResult<Option<ProposalResult>> {
    fetch_proposal(hash)
}

#[hdk_extern]
pub fn my_video_proposals(_: ()) -> ExternResult<Vec<ProposalResult>> {
    let me = agent_info()?.agent_initial_pubkey;
    let mut links = get_links(
        LinkQuery::try_new(me.clone(), LinkTypes::PublisherToProposal)?,
        GetStrategy::default()
    )?;
    links.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));
    let mut out = Vec::new();
    for link in links {
        let Some(hash) = link.target.into_action_hash() else { continue; };
        if let Some(record) = fetch_proposal(hash)? {
            if record.proposal.publisher == me.to_string() {
                out.push(record);
            }
        }
    }
    Ok(out)
}


#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct SubmitRightsReviewInput {
    pub proposal_hash: ActionHash,
    pub finding: String,
    pub reason_code: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct RightsReviewResult {
    pub action_hash: ActionHash,
    pub review: RightsReview,
}

#[hdk_extern]
pub fn my_reviewer_authority(_: ()) -> ExternResult<bool> {
    reviewer_allowed(&agent_info()?.agent_initial_pubkey)
}

/// Authorised reviewers are fixed by immutable DNA properties, never by a
/// caller-supplied reviewer string or a public proposal's self-attestation.
#[hdk_extern]
pub fn submit_rights_review(input: SubmitRightsReviewInput) -> ExternResult<ActionHash> {
    let me=agent_info()?.agent_initial_pubkey;
    if !reviewer_allowed(&me)? {
        return Err(wasm_error!(WasmErrorInner::Guest("Not an authorised reviewer".into())));
    }
    let Some(proposal)=fetch_proposal(input.proposal_hash.clone())? else {
        return Err(wasm_error!(WasmErrorInner::Guest("Unknown/invalid proposal".into())));
    };
    if proposal.proposal.publisher==me.to_string() {
        return Err(wasm_error!(WasmErrorInner::Guest("Cannot review own proposal".into())));
    }
    let review=RightsReview {
        schema: REVIEW_SCHEMA.into(),
        proposal_hash: input.proposal_hash.clone(),
        reviewer:me.to_string(),
        finding:input.finding,
        reason_code:input.reason_code,
        status:"recorded".into(),
        grants_playback:false,
        grants_export:false
    };
    validate_review_fields(&review).map_err(|why|
        wasm_error!(WasmErrorInner::Guest(format!("Review rejected: {why}"))))?;
    let hash=create_entry(EntryTypes::RightsReview(review))?;
    create_link(input.proposal_hash, hash.clone(), LinkTypes::ProposalToReview, ())?;
    Ok(hash)
}

/// Return all reviewer-authored evidence decisions. No automatic "approved"
/// synthesis: conflicting decisions and reviewer revocation require governance.
#[hdk_extern]
pub fn get_rights_reviews(proposal_hash: ActionHash) -> ExternResult<Vec<RightsReviewResult>> {
    if fetch_proposal(proposal_hash.clone())?.is_none() {
        return Ok(Vec::new());
    }
    let mut links=get_links(LinkQuery::try_new(
        proposal_hash.clone(),LinkTypes::ProposalToReview)?,GetStrategy::default())?;
    links.sort_by(|a,b| b.timestamp.cmp(&a.timestamp));
    let mut out=Vec::new();
    for link in links {
        let Some(hash)=link.target.into_action_hash() else {continue;};
        let Some(record)=get(hash.clone(),GetOptions::default())? else {continue;};
        let reviewer=record.action().author().clone();
        if !reviewer_allowed(&reviewer)? {continue;}
        let entry: Option<RightsReview>=record.entry().to_app_option()
            .map_err(|e|wasm_error!(WasmErrorInner::Guest(e.to_string())))?;
        if let Some(review)=entry {
            if review.proposal_hash==proposal_hash && review.reviewer==reviewer.to_string() &&
               validate_review_fields(&review).is_ok() {
                out.push(RightsReviewResult{action_hash:hash,review});
            }
        }
    }
    Ok(out)
}
