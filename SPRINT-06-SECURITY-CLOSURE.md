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

Rotating only a Holochain App API token is **not** sufficient. The helper below identifies the unique active grant by the existing cell, grant tag and signing-key assignee. Holochain 0.7 deliberately omits capability secrets from Admin grant listings, so a secret comparison is impossible. It also requests revoked grants and filters them locally to work around a 0.7.0 listing bug. It aborts if more than one grant matches. It creates a new signing key + cap secret restricted to the three catalogue functions, writes a **new 0600** JSON file, proves the replacement can make signed calls, revokes the **exact old grant action hash**, and checks that the old grant cannot sign while the new grant still can.

Keep the conductor on ports 65000/65001 running. Use the original auth file from Sprint 6 (even if its App API token expired).

```bash
cd /mnt/holochain/hv-sprint6-authfix-review
npm run catalogue:grant-rotate -- \\
  --admin 65000 \\
  --input /mnt/holochain/hv-sprint6-review/.local-catalogue-auth.json \\
  --output .local-catalogue-auth-rotated.json
```

The command above is a **dry-run grant audit**. If it finds exactly one active matching old grant, apply:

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

## Gate 4: Real two-agent authority test on a **separate mem sandbox only**

The genuine sandbox may be networked with public dev bootstrap/relay. **Never run this test against port 65000/65001 or an existing installed app.** The two-agent script refuses those ports and a conductor that already has apps or App interfaces; it also refuses explicit external bootstrap/relay URLs. It creates permanent synthetic DHT actions, so use a genuinely disposable in-memory network sandbox.

Terminal A:

```bash
mkdir -p "$HOME/.local/share/holochain-video/catalogue-security-test"
cd "$HOME/.local/share/holochain-video/catalogue-security-test"
hc sandbox create network mem
hc sandbox --force-admin-ports 65200 run
```

In terminal B, after ensuring the conductor is up and the app bundle exists:

```bash
cd /mnt/holochain/hv-sprint6-authfix-review
npm run catalogue:two-agent -- \\
  --admin 65200 --app 65201 \\
  --sandbox "$HOME/.local/share/holochain-video/catalogue-security-test" \\
  --happ "$PWD/dna/video_catalogue/workdir/video_catalogue.happ" \\
  --ack-throwaway-mem-network
```

The script requires an **empty throwaway conductor**, then installs two independent agents under separate local app IDs using the same DNA. It tests both signed identities, creates two synthetic unreviewed proposals, attempts a publisher/rights/status spoof in Agent B's request and confirms the zome ignores the spoof, and confirms the agents' own-proposal lists do not include each other's actions. A proposal is **public metadata**; this is an identity/integrity test, not a confidentiality test.

If the test passes, stop only this throwaway conductor. Do not delete the real catalogue sandbox.

## CI and acceptance

```bash
npm install
npm run test:catalogue
npm run test
npm run build
```

These unit/CI checks are not proof that a particular desktop was hardened, its old grant revoked or its files quarantined. Those three gates require the explicit **local apply** operations above and their results. Real two-agent integration requires an isolated Holochain 0.7 test conductor. Do not report these steps completed until their local outputs are checked.
