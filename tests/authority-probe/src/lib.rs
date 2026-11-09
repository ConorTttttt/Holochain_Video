//! TEST ONLY. Never packaged in the production hApp. Bypasses coordinator
//! convenience checks so the REAL compiled integrity zome must reject attacks.
use hdk::prelude::*;
use serde::{Deserialize, Serialize};
use video_catalogue_integrity::{EntryTypes, LinkTypes, VideoProposal, RightsReview};
#[hdk_extern]
pub fn raw_proposal(input: VideoProposal) -> ExternResult<ActionHash> {
    create_entry(EntryTypes::VideoProposal(input))
}
#[hdk_extern]
pub fn raw_review(input: RightsReview) -> ExternResult<ActionHash> {
    create_entry(EntryTypes::RightsReview(input))
}
#[derive(Debug, Serialize, Deserialize)]
pub struct ReviewLink { pub proposal: ActionHash, pub review: ActionHash }
#[hdk_extern]
pub fn raw_review_link(input: ReviewLink) -> ExternResult<ActionHash> {
    create_link(input.proposal, input.review, LinkTypes::ProposalToReview, ())
}
#[derive(Debug, Serialize, Deserialize)]
pub struct UpdateReview { pub original: ActionHash, pub review: RightsReview }
#[hdk_extern]
pub fn raw_update_review(input: UpdateReview) -> ExternResult<ActionHash> {
    update_entry(input.original, EntryTypes::RightsReview(input.review))
}
#[hdk_extern]
pub fn raw_delete_entry(hash: ActionHash) -> ExternResult<ActionHash> {
    delete_entry(hash)
}
#[hdk_extern]
pub fn raw_record(hash: ActionHash) -> ExternResult<Option<Record>> {
    get(hash,GetOptions::default())
}
