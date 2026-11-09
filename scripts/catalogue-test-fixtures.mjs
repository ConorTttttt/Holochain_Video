// Shared by the original two-agent check and the isolated acceptance extension.
// Metadata is synthetic; no receipt, media URL or existing identity is read.
export function syntheticCatalogueProposal(tag,claims={}) {
  return { title:'Synthetic isolated security test '+tag,creator_display_name:'Synthetic '+tag,
    description:'Offline two-agent authority test; no actual media.',
    source_sha256:(tag==='A'?'a':'b').repeat(64),source_bytes:1024,
    rights_basis:'original',export_permission_claimed:false,offer_intent:'free',...claims };
}
