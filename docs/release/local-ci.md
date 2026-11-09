# Local CI for RC Sprint 1

`npm run ci:local` executes the complete consolidated automated matrix without GitHub-hosted runners. `npm run ci:local:quick` executes the runner self-tests, application units, catalogue/reviewer/viewer contracts and TypeScript/Vite build. Quick PASS is development feedback, not full release acceptance.

## Prepare once with network access

Use Linux with util-linux `unshare`, iproute2 `ip`, Git, Node 22.23.4/npm 10.9.9, Rust 1.99.0 and FFmpeg/FFprobe (validated with 8.0.1). Node must meet package.json's >=22.12 requirement. Install dependencies and browsers from the committed locks:

```bash
npm ci --no-audit --no-fund
npx playwright install --with-deps chromium
rustup toolchain install 1.99.0 --profile minimal --target wasm32-unknown-unknown
cargo +1.99.0 fetch --locked --manifest-path dna/video_catalogue/Cargo.toml
```

Linux user, network and PID namespaces must be permitted for the current user. No root/sudo runner or automatic firewall/sysctl/security-profile change is provided. If your distribution blocks unprivileged namespaces, use an administrator-configured isolated Linux VM/container with namespace support. Windows/macOS users need such a Linux environment; there is no unsafe host-network fallback.

The runner uses the public registry caches in the current Cargo home and npm cache, plus the installed Playwright browser cache. It never copies Cargo credentials/config, npm authentication config or private catalogue auth files. If a locked package is missing from cache, offline install fails: run the preparation commands explicitly, then retry. Dependency lifecycle scripts are disabled in the isolated `npm ci --offline --ignore-scripts` install. These regressions do not launch Electron or require its downloaded desktop binary; platform acceptance stays separate. Esbuild uses the locked platform package. Preparation may download trusted tool/dependency assets; test execution itself has no external route.

## Execute

```bash
npm run ci:local
npm run ci:local:quick
```

Run from the checkout under review. Only Git-tracked files are copied, using their working-tree contents, so stage new source files with `git add` before running. Modified/deleted tracked files are reflected and reported as dirty. Untracked files are excluded. Reports include the commit, branch, dirty state, source snapshot and lockfile SHA-256 hashes; they do not claim a dirty run is evidence for an unmodified commit.

Each run creates `test-results/local-ci/<UTC-timestamp>-<pid>/` containing:

- `report.json`: machine-readable identity, tool versions, isolation evidence, command/exit status, test counts and overall PASS/FAIL.
- `summary.md`: readable command table and manual exclusions.
- `logs/`: complete command output from the synthetic test environment.
- `artifacts/`: separate Playwright browser/MoQ/ingest traces on failure.
- `isolation.log`: namespace startup diagnostics, if applicable.

`test-results/local-ci/latest.json` points to the latest run. Reports are ignored by Git by default; inspect and deliberately attach/share the selected evidence or commit a reviewed summary under docs/release. Runs retain prior reports rather than overwriting them. Temporary source, build, home, uploads and test artifacts are deleted after their reports are copied back. The script never cleans the user's existing reports/media. Concurrent runs use separate namespaces and directories; `latest.json` is only a convenience pointer.

## What runs

Full mode runs offline locked npm install, the runner's report-policy tests, `demo:vod`, `test:fixtures`, `test:vod`, `test:creator`, `test:ingest`, `test`, `test:catalogue`, `test:review`, `test:viewer`, `build`, `test:browser`, `test:live-ui`, `test:upload-ui`, native Rust tests and release wasm32 compilation. Existing tests and build scripts are reused. Rust uses `--locked --offline`; WASM retains `--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined`. Missing tools, caches, browsers, failed builds, nonzero exits, timeouts, absent test summaries, unexpected skipped/cancelled tests or unstarted required commands cannot produce PASS. Each command has a 30-minute timeout. Every check is attempted so one failure does not hide later results.

There are exactly two expected opt-in exclusions in full mode: the real-conductor Node auth test and real-conductor browser test. Quick mode excludes only the Node live test among its executed commands. The clean environment does not forward CATALOGUE_LIVE_AUTH, CATALOGUE_LIVE_SUBMIT, upstream ports, NODE_OPTIONS, proxy variables or private app environment. Reports distinguish these separate manual tests from required automated tests; an additional unexpected skip fails the run. Two-agent DHT and host grant mutation are never invoked by this pipeline.

## Isolation and safety

A clean temporary source snapshot excludes .git, node_modules, reports, private .env and local auth files. `unshare` creates new unprivileged user/network/PID namespaces. Before tests, the worker verifies it is PID 1, that its network namespace differs from the parent's, and that only loopback exists with no external routes. It binds/closes the development/conductor ports inside that namespace to prove they are unused there; it never probes host services. Only the new namespace's loopback is brought up. Namespace teardown kills its remaining child processes; per-command process groups are cleaned up. No host service is stopped.

HOME, TMPDIR, npm config/cache wrapper, Cargo home/target and upload home are temporary. Only dependency registry cache data and installed tools/browser binaries are reused; real auth/config is excluded. This protects against accidental service/data interactions in trusted repository tests. It is not a filesystem sandbox for malicious code: do not run an untrusted PR on a workstation with valuable accessible data. Run untrusted code in a disposable VM with separately prepared caches.

## Troubleshooting and acceptance

A namespace refusal writes FAIL with no tests started. Do not replace unshare with host networking or reuse running Vite/ingest/MoQ servers. An npm offline error means preparation/cache is incomplete. Missing Chromium or system libraries requires the explicit Playwright setup command. Cargo cache/target errors require the pinned toolchain, target and locked fetch. Read the failing command's log; logs originate from a synthetic clean environment, but still review them before sharing.

The validation record in `docs/release/local-ci-validation.md` records full/quick execution, deliberate failing-test detection and host metadata/listener preservation. Local PASS can support PR #30 only after maintainers approve this alternative acceptance procedure. GitHub's billing-blocked checks remain failed; no branch protection, required check, repository visibility or account billing setting is changed. Issue #31 remains open pending approval and validation. Real two-agent/reviewer/migration, host security closure and platform/endurance acceptance (#20–22, #28–29) remain separate.
