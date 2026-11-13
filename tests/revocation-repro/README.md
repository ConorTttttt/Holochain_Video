# Capability-only revocation reproduction (Holochain 0.7.0)

Opt-in reviewer tooling. Not part of `npm run ci:local` or the acceptance suite. It uses only a
fresh disposable conductor, agent and credentials inside a private loopback-only network
namespace, and deletes its temporary directory afterwards.

It isolates the root cause of the PR #33 revocation failure: the 0.7.0 admin
`RevokeZomeCallCapability` writes a `Delete` whose `deletes_entry_address` is a re-hash of the
re-read grant. `GrantedFunctions::Listed` is a `HashSet`, so for grants listing two or more
functions that hash usually differs from the grant's `Create` entry hash. The grant listing
(keyed by action hash) reports it revoked, while zome-call authorisation (keyed by entry hash)
keeps accepting the signer. Results: [`revocation-root-cause.json`](../../docs/release/evidence/holochain-authority/revocation-root-cause.json).

Requires `holochain`/`hc` 0.7.0, Rust 1.99.0 with `wasm32-unknown-unknown`, `unshare` and `ip`.

```bash
# 1. Pure-type proof against the exact holochain_integrity_types 0.7.0 crate (no conductor).
cargo +1.99.0 run --locked --release --manifest-path tests/revocation-repro/hashset-proof/Cargo.toml

# 2. Disposable capability-only DNA.
RUSTFLAGS='--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined' \
  cargo +1.99.0 build --locked --release --target wasm32-unknown-unknown \
  --manifest-path tests/revocation-repro/dna/Cargo.toml

# 3. Real conductor, private user+network namespace, loopback only.
PARENT_NET=$(readlink /proc/self/ns/net) unshare --user --map-root-user --net --fork sh -c \
  'ip link set lo up && node tests/revocation-repro/repro.mjs \
     tests/revocation-repro/dna/target/wasm32-unknown-unknown/release test-results/revocation-repro'
```

Each output line is `shape | rep | before revoke | same App connection | new App connection |
after conductor restart | deleteEntryAddressMatchesGrant`. Only the conductor's
`zome_call_unauthorized … BadCapGrant` response is reported as `denied`.
