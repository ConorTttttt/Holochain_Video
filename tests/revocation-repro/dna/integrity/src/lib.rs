// Disposable capability-only reproduction DNA: no app entries, accepts all ops.
use hdi::prelude::*;
#[hdk_extern]
pub fn validate(_op: Op) -> ExternResult<ValidateCallbackResult> { Ok(ValidateCallbackResult::Valid) }
