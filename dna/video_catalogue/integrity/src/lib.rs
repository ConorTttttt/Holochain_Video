//! DHT validation for agent-authored, immutable, UNREVIEWED video proposals.
//! The entry contains metadata/checksums, never video bytes, licences, keys or
//! the local ingest service's unauthenticated receipt ID.
//!
//! IMPORTANT: a signed Holochain proposal is NOT proof of rights or permission
//! to serve or sell the referenced video. No published/approved entry exists.

use hdi::prelude::*;

#[hdk_entry_helper]
#[derive(Clone, PartialEq)]
pub struct VideoProposal {
    pub schema: String,
    /// String-encoded real Holochain agent initial pubkey, NOT a display name.
    pub publisher: String,
    pub title: String,
    pub creator_display_name: String,
    /// Public short synopsis only; sensitive contracts are not stored.
    pub description: String,
    /// Source bytes do not enter the DHT; only SHA-256 of local quarantine.
    pub source_sha256: String,
    pub source_bytes: u64,
    /// Original or licensed is a creator SELF-ASSERTION, not verified provenance.
    pub rights_basis: String,
    pub export_permission_claimed: bool,
    pub offer_intent: String,
    /// Always "awaiting_review"; this DNA has NO trusted publish transition.
    pub status: String,
    pub rights_verified: bool,
    pub publicly_playable: bool,
}

#[hdk_entry_types]
#[unit_enum(UnitEntryTypes)]
pub enum EntryTypes {
    VideoProposal(VideoProposal),
    RightsReview(RightsReview),
}

#[hdk_link_types]
pub enum LinkTypes {
    /// Real agent key -> that same agent's proposal action; not a public index.
    PublisherToProposal,
    /// Original proposal action -> independent allowlisted review action.
    ProposalToReview,
}


pub const REVIEW_SCHEMA: &str = "holochain-video.rights-review.v1";

/// This is immutable DNA-level governance. Missing/empty reviewer agents means
/// all review writes are denied. Modifying reviewer identities changes DNA hash;
/// it is NOT a mutable client-side ACL.
#[dna_properties]
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct ReviewGovernance {
    pub reviewer_agents: Vec<AgentPubKey>,
}

pub fn reviewer_allowed(author: &AgentPubKey) -> ExternResult<bool> {
    let rules=ReviewGovernance::try_from_dna_properties()?;
    Ok(rules.reviewer_agents.iter().any(|agent| agent==author))
}

/// Rights review is independently authored public metadata. It is never an
/// automatic licence, asset-verification certificate or streaming grant.
#[hdk_entry_helper]
#[derive(Clone, PartialEq)]
pub struct RightsReview {
    pub schema: String,
    pub proposal_hash: ActionHash,
    pub reviewer: String,
    /// "evidence_checked", "rejected", or "needs_information".
    pub finding: String,
    /// Deliberately predefined: no contracts, private evidence or free text.
    pub reason_code: String,
    pub status: String,
    pub grants_playback: bool,
    pub grants_export: bool,
}

pub fn validate_review_fields(d: &RightsReview) -> Result<(),String> {
    if d.schema != REVIEW_SCHEMA || d.status != "recorded" {
        return Err("invalid review schema or lifecycle".into());
    }
    if !["evidence_checked", "rejected", "needs_information"].contains(&d.finding.as_str()) {
        return Err("invalid review finding".into());
    }
    if !["original_evidence", "licensed_evidence", "missing_rights", "needs_documents", "other"]
        .contains(&d.reason_code.as_str()) {
        return Err("invalid non-sensitive review reason".into());
    }
    if d.grants_playback || d.grants_export {
        return Err("review decision cannot grant playback or exported files".into());
    }
    Ok(())
}

fn validate_review_entry(
    author: &AgentPubKey, review: &RightsReview,
) -> ExternResult<ValidateCallbackResult> {
    if review.reviewer != author.to_string() {
        return Ok(ValidateCallbackResult::Invalid("reviewer identity must equal signed author".into()));
    }
    if !reviewer_allowed(author)? {
        return Ok(ValidateCallbackResult::Invalid("author not in DNA reviewer allowlist".into()));
    }
    if let Err(why)=validate_review_fields(review) {
        return Ok(ValidateCallbackResult::Invalid(why));
    }
    let record=must_get_valid_record(review.proposal_hash.clone())?;
    let proposal: Option<VideoProposal>=record.entry().to_app_option()
        .map_err(|e| wasm_error!(WasmErrorInner::Guest(e.to_string())))?;
    let Some(proposal)=proposal else {
        return Ok(ValidateCallbackResult::Invalid("review target is not a video proposal".into()));
    };
    if record.action().author().to_string()!=proposal.publisher {
        return Ok(ValidateCallbackResult::Invalid("target proposal is not author-bound".into()));
    }
    if proposal.publisher==author.to_string() {
        return Ok(ValidateCallbackResult::Invalid("publisher cannot review own proposal".into()));
    }
    Ok(ValidateCallbackResult::Valid)
}

const SCHEMA: &str = "holochain-video.catalogue-proposal.v1";

pub fn validate_fields(p: &VideoProposal) -> Result<(), String> {
    fn visible(text: &str, min: usize, max: usize) -> bool {
        let trimmed = text.trim();
        trimmed.len() >= min &&
            trimmed.len() <= max &&
            !trimmed.chars().any(|c| c.is_control())
    }
    if p.schema != SCHEMA { return Err("invalid proposal schema".into()); }
    if !visible(&p.title, 1, 160) { return Err("invalid title".into()); }
    if !visible(&p.creator_display_name, 1, 100) { return Err("invalid creator name".into()); }
    if !visible(&p.description, 0, 500) { return Err("invalid public description".into()); }
    if p.source_sha256.len() != 64 ||
       !p.source_sha256.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) {
        return Err("source SHA-256 must be lowercase hex".into());
    }
    if p.source_bytes == 0 || p.source_bytes > 2 * 1024 * 1024 * 1024 {
        return Err("source byte count outside local ingest limit".into());
    }
    if p.rights_basis != "original" && p.rights_basis != "licensed" {
        return Err("rights basis must be original or licensed".into());
    }
    if !["free", "rental", "subscription", "permanent-export"].contains(&p.offer_intent.as_str()) {
        return Err("invalid offer intent".into());
    }
    if p.offer_intent == "permanent-export" && !p.export_permission_claimed {
        return Err("permanent export requires separate rights claim".into());
    }
    if p.status != "awaiting_review" || p.rights_verified || p.publicly_playable {
        return Err("publication/rights approval cannot be self-asserted".into());
    }
    if !visible(&p.publisher, 30, 100) {
        return Err("invalid agent pubkey representation".into());
    }
    Ok(())
}

#[hdk_extern]
pub fn genesis_self_check(_data: GenesisSelfCheckData) -> ExternResult<ValidateCallbackResult> {
    Ok(ValidateCallbackResult::Valid)
}

#[hdk_extern]
pub fn validate(op: Op) -> ExternResult<ValidateCallbackResult> {
    match op.flattened::<EntryTypes, LinkTypes>()? {
        FlatOp::CreateEntry(OpEntry::CreateEntry { app_entry, action }) => {
            match app_entry {
                EntryTypes::VideoProposal(p) => {
                    if p.publisher != action.author().to_string() {
                        return Ok(ValidateCallbackResult::Invalid(
                            "proposal publisher is not the signed action author".into(),
                        ));
                    }
                    Ok(match validate_fields(&p) {
                        Ok(()) => ValidateCallbackResult::Valid,
                        Err(err) => ValidateCallbackResult::Invalid(err),
                    })
                }
                EntryTypes::RightsReview(review) => validate_review_entry(action.author(), &review),
            }
        }
        FlatOp::CreateEntry(_) => Ok(ValidateCallbackResult::Valid),
        FlatOp::Link(OpLink::CreateLink { link_type: LinkTypes::PublisherToProposal, action }) => {
            let Some(base) = action.base_address.clone().into_agent_pub_key() else {
                return Ok(ValidateCallbackResult::Invalid(
                    "proposal index base must be an agent public key".into()));
            };
            if &base != action.author() {
                return Ok(ValidateCallbackResult::Invalid(
                    "cannot index another publisher's proposals".into()));
            }
            let Some(target) = action.target_address.clone().into_action_hash() else {
                return Ok(ValidateCallbackResult::Invalid(
                    "proposal index target must be an action".into()));
            };
            let target_action = must_get_action(target)?;
            if target_action.action().author() != action.author() {
                return Ok(ValidateCallbackResult::Invalid(
                    "cannot link another publisher's action".into()));
            }
            Ok(ValidateCallbackResult::Valid)
        }
        FlatOp::Link(OpLink::CreateLink { link_type: LinkTypes::ProposalToReview, action }) => {
            if !reviewer_allowed(action.author())? {
                return Ok(ValidateCallbackResult::Invalid("linking author not an authorised reviewer".into()));
            }
            let Some(base)=action.base_address.clone().into_action_hash() else {
                return Ok(ValidateCallbackResult::Invalid("review link base must be proposal action".into()));
            };
            let Some(target)=action.target_address.clone().into_action_hash() else {
                return Ok(ValidateCallbackResult::Invalid("review link target must be review action".into()));
            };
            let record=must_get_valid_record(target)?;
            if record.action().author()!=action.author() {
                return Ok(ValidateCallbackResult::Invalid("review link targets another author".into()));
            }
            let review: Option<RightsReview>=record.entry().to_app_option()
                .map_err(|e| wasm_error!(WasmErrorInner::Guest(e.to_string())))?;
            let Some(review)=review else {
                return Ok(ValidateCallbackResult::Invalid("link does not point to rights review".into()));
            };
            if review.proposal_hash!=base || review.reviewer!=action.author().to_string() {
                return Ok(ValidateCallbackResult::Invalid("review link not matched to proposal and author".into()));
            }
            Ok(ValidateCallbackResult::Valid)
        }
        FlatOp::Link(OpLink::DeleteLink { .. }) |
        FlatOp::Update(_) | FlatOp::Delete(_) => Ok(ValidateCallbackResult::Invalid(
            "proposal records and links are append-only in Sprint 6".into()
        )),
        FlatOp::CreateRecord(_) | FlatOp::AgentActivity(_) => Ok(ValidateCallbackResult::Valid),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> VideoProposal {
        VideoProposal {
            schema: SCHEMA.into(),
            publisher: "uhCAk-any-agent-representation-with-valid-length".into(),
            title: "Test film".into(),
            creator_display_name: "Sample Creator".into(),
            description: "".into(),
            source_sha256: "a".repeat(64),
            source_bytes: 128,
            rights_basis: "original".into(),
            export_permission_claimed: false,
            offer_intent: "free".into(),
            status: "awaiting_review".into(),
            rights_verified: false,
            publicly_playable: false,
        }
    }
    #[test]
    fn unreviewed_proposal_fields_are_valid() {
        assert!(validate_fields(&sample()).is_ok());
    }
    #[test]
    fn self_approval_and_paid_export_without_permission_fail() {
        let mut p = sample();
        p.rights_verified = true;
        assert!(validate_fields(&p).is_err());
        p.rights_verified = false;
        p.publicly_playable = true;
        assert!(validate_fields(&p).is_err());
        p.publicly_playable = false;
        p.offer_intent = "permanent-export".into();
        assert!(validate_fields(&p).is_err());
    }
    #[test]
    fn review_entries_cannot_claim_to_grant_access() {
        let mut r=RightsReview{
            schema:REVIEW_SCHEMA.into(),
            proposal_hash: ActionHash::from_raw_36(vec![0;36]),
            reviewer:"test reviewer".into(),
            finding:"evidence_checked".into(),
            reason_code:"original_evidence".into(),
            status:"recorded".into(),
            grants_playback:false,
            grants_export:false,
        };
        assert!(validate_review_fields(&r).is_ok());
        r.grants_playback=true;
        assert!(validate_review_fields(&r).is_err());
        r.grants_playback=false;
        r.finding="approved_for_public_playback".into();
        assert!(validate_review_fields(&r).is_err());
    }
    #[test]
    fn hash_size_and_metadata_limits_are_enforced() {
        let mut p = sample();
        p.source_sha256 = "../../other".into();
        assert!(validate_fields(&p).is_err());
        p = sample();
        p.source_bytes = 0;
        assert!(validate_fields(&p).is_err());
        p = sample();
        p.title = "x".repeat(161);
        assert!(validate_fields(&p).is_err());
    }
}
