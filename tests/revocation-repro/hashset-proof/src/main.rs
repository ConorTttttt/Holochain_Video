// Mirrors Holochain 0.7.0 RevokeZomeCallCapability: the grant's Create action carries
// EntryHash(original in-memory entry); revocation re-reads the stored entry (fresh
// deserialization) and re-hashes it to fill Delete.deletes_entry_address.
use holo_hash::{AgentPubKey, EntryHash};
use holochain_integrity_types::prelude::*;
use holochain_serialized_bytes::prelude::*;
use std::collections::{BTreeSet, HashSet};

fn grant(n: usize) -> Entry {
    let functions = if n == 0 { GrantedFunctions::All } else {
        GrantedFunctions::Listed((1..=n).map(|i| (ZomeName::from("video_catalogue"), FunctionName::from(format!("fn_{i}")))).collect::<HashSet<_>>())
    };
    let mut assignees = BTreeSet::new();
    assignees.insert(AgentPubKey::from_raw_36(vec![7; 36]));
    Entry::CapGrant(ZomeCallCapGrant { tag: "zome-call-signing-key".into(),
        access: CapAccess::Assigned { secret: CapSecret::from([9u8; 64]), assignees }, functions })
}
fn main() {
    for n in [0usize, 1, 2, 6, 7] {
        let trials = 1000;
        let mut mismatches = 0;
        for _ in 0..trials {
            let original = grant(n);
            let create_hash = EntryHash::with_data_sync(&original);         // grant_zome_call_capability
            let stored: SerializedBytes = original.clone().try_into().unwrap(); // persisted blob
            let reread: Entry = stored.try_into().unwrap();                   // source_chain.query on revoke
            let delete_hash = EntryHash::with_data_sync(&reread);             // revoke_zome_call_capability
            if create_hash != delete_hash { mismatches += 1; }
        }
        println!("functions={} ({}) mismatched_delete_entry_address={}/{}", n, if n==0 {"All"} else {"Listed"}, mismatches, trials);
    }
}
