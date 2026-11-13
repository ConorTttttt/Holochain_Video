// Seven trivially distinct read-only functions so grants can list 1..7 functions.
use hdk::prelude::*;
macro_rules! f { ($($n:ident),*) => { $( #[hdk_extern] pub fn $n(_: ()) -> ExternResult<AgentPubKey> { Ok(agent_info()?.agent_initial_pubkey) } )* } }
f!(f1, f2, f3, f4, f5, f6, f7);
