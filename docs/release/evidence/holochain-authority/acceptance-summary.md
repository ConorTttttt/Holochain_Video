# Real Holochain authority acceptance: FAIL

Commit: f08712d80969eb9e4e16a604da18a00203529ccf · Dirty: false
Started: 2026-11-09T19:41:23.414Z · Finished: 2026-11-09T19:42:52.231Z

| Scenario | Enforcement layer | Result |
| --- | --- | --- |
| empty-Alice-no-authority | coordinator | PASS |
| empty-Alice-review-denied | coordinator | PASS |
| empty-Alice-raw-review-denied | integrity | PASS |
| empty-Bob-no-authority | coordinator | PASS |
| empty-Bob-review-denied | coordinator | PASS |
| empty-Bob-raw-review-denied | integrity | PASS |
| empty-Charlie-no-authority | coordinator | PASS |
| empty-Charlie-review-denied | coordinator | PASS |
| empty-Charlie-raw-review-denied | integrity | PASS |
| distinct-signed-publisher-identities | signing | PASS |
| alice-and-bob-create-author-bound-proposals | coordinator | PASS |
| publisher-lists-own-records-only | coordinator | PASS |
| Alice-signed-as-other-agent-denied | signing | PASS |
| Alice-raw-publisher-forgery-denied | integrity | PASS |
| Alice-raw-approval-status-denied | integrity | PASS |
| Alice-raw-approval-rights_verified-denied | integrity | PASS |
| Alice-raw-approval-publicly_playable-denied | integrity | PASS |
| Bob-signed-as-other-agent-denied | signing | PASS |
| Bob-raw-publisher-forgery-denied | integrity | PASS |
| Bob-raw-approval-status-denied | integrity | PASS |
| Bob-raw-approval-rights_verified-denied | integrity | PASS |
| Bob-raw-approval-publicly_playable-denied | integrity | PASS |
| malformed-proposal-integrity-denied | integrity | PASS |
| raw-valid-control-enters-real-integrity | integrity | PASS |
| publisher-and-reviewer-grants-explicitly-listed | capability | PASS |
| publisher-default-grant-cannot-review | capability | PASS |
| charlie-default-grant-cannot-review | capability | PASS |
| signing-permission-does-not-create-reviewer-authority | coordinator | PASS |
| charlie-raw-review-integrity-denied | integrity | PASS |
| alice-raw-self-review-integrity-denied | integrity | PASS |
| allowlisted-bob-self-review-coordinator-denied | coordinator | PASS |
| allowlisted-bob-self-review-integrity-denied | integrity | PASS |
| independent-bob-records-conflicting-findings | coordinator | PASS |
| bob-retrieves-own-two-findings | coordinator | PASS |
| independent-conductor-retrieves-attributed-findings | peer-read | PASS |
| forged-reviewer-integrity-denied | integrity | PASS |
| invalid-finding-integrity-denied | integrity | PASS |
| invalid-reason-integrity-denied | integrity | PASS |
| playback-grant-integrity-denied | integrity | PASS |
| export-grant-integrity-denied | integrity | PASS |
| invalid-reference-integrity-denied | integrity | PASS |
| mismatched-review-link-denied | integrity | PASS |
| unlisted-review-link-denied | integrity | PASS |
| review-update-denied | integrity | PASS |
| review-delete-denied | integrity | PASS |
| proposal-delete-denied | integrity | PASS |
| reviewer-grant-cannot-call-test-coordinator | capability | PASS |
| missing-grant-denied | capability | PASS |
| invalid-grant-denied | capability | PASS |
| disposable-grant-revocation-acknowledged | capability | PASS |
| replacement-disposable-reviewer-grant-valid | capability | PASS |
| rotated-reviewer-scope-still-denies-self-review | coordinator | PASS |
| findings-never-authorise-publication | peer-read | PASS |
| revoked-disposable-grant-denied | capability | FAIL |

Failure stage: revoked-disposable-grant-denied (acceptance_failed).

No unexecuted scenario is marked passing. Raw conductor errors, tokens, keys and capability secrets are excluded.
