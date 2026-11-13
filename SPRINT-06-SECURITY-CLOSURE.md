# Sprint 6: local sandbox security closure

These are DEVELOPMENT TOOLS, not a production identity-management layer. Never post a credential JSON, capability secret, private signing key, raw conductor error, or full conductor config. **The real agent and hApp are preserved.** The project does not approve rights or publish videos.

## Gate 1: Restrict Admin API browser origins

Only edit the EXISTING sandbox. `hc sandbox` records its config directory in `.hc`. The generated config can default to `allowed_origins: '*'`. Other websites can make browser requests to a permissive Admin API on localhost; narrowing Origin is worthwhile but not full authentication. Keep the Admin API bound to loopback, use an isolated browser profile for local dev and do not navigate untrusted pages while it runs.

```bash
cd /mnt/holochain/hv-sprint6-authfix-review
npm run catalogue:admin-harden -- --sandbox "$HOME/.local/share/holochain-video/catalogue-sandbox"
```

**Stop the EXISTING conductor with Ctrl+C in its sandbox terminal first.** Do not run a second conductor and do not clean/delete the sandbox. Then:

```bash
npm run catalogue:admin-harden -- --sandbox "$HOME/.local/share/holochain-video/catalogue-sandbox" --apply
cd "$HOME/.local/share/holochain-video/catalogue-sandbox"
hc sandbox --force-admin-ports 65000 run
```

The tool refuses ambiguous sandbox configurations, existing backups and a listening 65000; it writes a private backup and changes the one Admin origin to `http://127.0.0.1:5173`. Check `ss -ltnp | grep -E ':(65000|65001)\\b'` in another terminal. Do not post the backup.

## Gate 2: Replace the exposed capability grant for the SAME agent

Rotating only a Holochain App API token is **not** sufficient. The helper identifies every active grant of the existing cell, grant tag and old signing-key assignee. Holochain 0.7 deliberately omits capability secrets from Admin grant listings, so a secret comparison is impossible; it also lists revoked grants and filters them locally because 0.7.0's `include_revoked:false` returns no grants at all.

Holochain 0.7.0's `RevokeZomeCallCapability` only takes effect at runtime for a grant of all functions or of exactly one function: for a grant listing several functions it records a Delete that the zome-call check never matches, so the old signer keeps working (root cause in [rc-sprint1-holochain-acceptance.md](docs/release/rc-sprint1-holochain-acceptance.md)). The helper therefore **refuses, before writing anything,** an old credential issued as one multi-function grant (`legacy_multi_function_grant_not_revocable`). Otherwise it creates a new signing key + cap secret as one single-function grant per function of the selected catalogue role (publisher, or `--reviewer`), writes a **new 0600** JSON file, proves the replacement can make signed calls, revokes **every grant of the old signer by exact action hash**, and requires the old signer to be refused with the conductor's exact `BadCapGrant` response while the new grant still works. Revocation writes Delete actions that the current production integrity rejects, so peers may warrant the agent; see the release blockers in that document before rotating on a shared network.

Keep the conductor on ports 65000/65001 running. Use the original auth file from Sprint 6 (even if its App API token expired).

```bash
cd /mnt/holochain/hv-sprint6-authfix-review
npm run catalogue:grant-rotate -- \\
  --admin 65000 \\
  --input /mnt/holochain/hv-sprint6-review/.local-catalogue-auth.json \\
  --output .local-catalogue-auth-rotated.json
```

The command above is a **dry-run grant audit**. If it reports every active grant of the old signer as revocable, apply:

```bash
npm run catalogue:grant-rotate -- \\
  --admin 65000 \\
  --input /mnt/holochain/hv-sprint6-review/.local-catalogue-auth.json \\
  --output .local-catalogue-auth-rotated.json \\
  --apply
stat -c '%a %n' .local-catalogue-auth-rotated.json
CATALOGUE_LIVE_AUTH="$PWD/.local-catalogue-auth-rotated.json" node --test tests/catalogue-live.test.mjs
```

If a step fails, **do not run it again blindly**. A partial rotation may have created a new grant or file. Retain both private files and inspect the stage. Never print the original or rotated JSON. Reimport only the rotated file into Chrome and check `Connected as ... · signed call verified`. Once replacement and old-grant rejection are confirmed, delete superseded credential files from both worktrees (including prior renewed copies) using local interactive removal, rather than uploading them or committing them. Restrict filesystem access even after deleting copies; SSD deletion does not guarantee media erasure.

**Caveat:** The script revokes precisely the matching *capability grant*. It does not and should not revoke the agent key or reinstall the hApp. The broader sandbox remains a nonproduction environment.

## Gate 3: Review and quarantine exactly five accidental uploads

The accidental uploader reportedly created five `Synthetic video test` uploads of **1,209,900 bytes** around **2026-11-08 18:57 UTC**. This tool does not infer that *any* file with that name can be deleted. It matches schema, exact title, size, time window, quarantined/unpublished flags, receipt ID and actual raw SHA-256. It prints only candidate IDs, timestamps, sizes and hash-check status.

```bash
cd /mnt/holochain/hv-sprint6-authfix-review
npm run catalogue:uploads-audit
```

Review the reported five IDs. Leave any unmatched real uploads intact. For the actual move, first stop `npm run dev:ingest` with Ctrl+C; port 4785 must be free. Then specify **all five exact IDs** that were printed:

```bash
npm run catalogue:uploads-audit -- \\
  --ids ID1,ID2,ID3,ID4,ID5 \\
  --apply
```

Replace the placeholders with the actual 32-character hexadecimal IDs, not descriptions. The tool refuses missing, extra, mismatched or altered candidates, and moves files (including optional tus metadata) into a **private recoverable trash directory** under the store. It does not delete files irreversibly. Restart your app after inspecting the move. Do not clear trash until you are certain none of those videos is needed.

## Gate 4: Real authority acceptance on disposable isolated conductors

Use the RC acceptance launcher from the implementation checkout:

```bash
npm run catalogue:acceptance:isolated
```

See [real-agent acceptance and migration proposal](docs/release/rc-sprint1-holochain-acceptance.md) for prerequisites, results and the enforcement matrix. The launcher verifies a distinct loopback-only network namespace before starting conductors and before every signed call, creates fresh isolated filesystems/keystores and cleans up only its owned temporary environment. It exercises Alice/Bob publisher authority and three-agent reviewer governance with actual production integrity WASM.

Holochain 0.7 requires an explicit plaintext opt-in for the pinned HTTP relay. The operator approved exactly `advanced: {irohTransport: {relayAllowPlainText: true}}` for disposable tests; null is also accepted and every other advanced setting is rejected. Both URLs remain exactly `http://127.0.0.1:9/`. A bootstrap/relay process owned by the launcher runs on that endpoint inside the isolated namespace. It is not a host service and has no external route.

The older two-terminal procedure is superseded: `network mem` and loopback URL settings alone do not establish isolation or provide the relay needed by Holochain 0.7. The legacy `catalogue:two-agent` script now also requires verified namespace isolation. Never point either harness at the existing sandbox or run these steps to modify it. Synthetic proposals/findings are immutable public test metadata, not media or playback grants.

## CI and acceptance

```bash
npm install
npm run test:catalogue
npm run test
npm run build
```

These unit/CI checks are not proof that a particular desktop was hardened, its old grant revoked or its files quarantined. Those three gates require the explicit **local apply** operations above and their results. Real two-agent integration requires an isolated Holochain 0.7 test conductor. Do not report these steps completed until their local outputs are checked.
