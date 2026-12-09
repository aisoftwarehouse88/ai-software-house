# ASH-022 — Unified Runner integration, phase 1

Status: developed and verified in Linux fixtures only. No new model calls, no Windows install, no live deployment, no candidate promotion. The original production/legacy workspaces and permits are untouched.

## Scope
One local release registry and durable dispatch journal using Node 22 SQLite. This is an internal module, not another Founder-facing launcher. The current fixed, fictional five-stage website fixture is the only enabled action. Do not use this controller to dispatch live projects or import existing live jobs. The controller uses the reviewed renderer with the exact aligned fixture manifest, not a modified legacy manifest. No arbitrary commands, network queue, arbitrary release, AI dispatch, remote updater, automatic rollback or production activation.

- `stage` verifies a trusted, hard-coded manifest pin and all 46 payload hashes and the exact directory inventory; copies to a separate content-addressed release directory and validates again. Failed/orphan staging requires diagnosis.
- `select` selects the default for future fixture jobs only. `create` binds job id, project, action and release durably. Duplicate id returns the original job if its project and action agree, not the currently selected release.
- `run` reserves a job before starting a fixed subprocess (existing fixture-release-check); no launch arguments are accepted from a job. SQLite serializes reservations. A RUNNING/INTERRUPTED job freezes dispatch and release selection; no blind replay or automatic recovery.
- Completion checks the actual output bytes, independent expected fixture artifact digest for the pinned release, exact five succeeded actions, fixture review and report. Completed replay checks retained evidence without invoking the subprocess. An old review/report cannot validate the new release's artifact.
- Job/project arguments are scope checks for trusted local callers, not a general authentication or tenant security boundary. Local users with write access to the database/release files are not considered hostile administrators; hashes are not signatures. Filesystem TOCTOU, hardlinks, Windows ACLs, full process containment, durable filesystem transactions across crashes and recovery/reconciliation remain open. No claims of strong sandbox isolation. Interrupted reservations are conservatively frozen; no automated unlock.

## Reproduction (Linux, Node 22.16.0)
Use the verified historic ASH-022-Adaptive-Live-Runner.zip (Drive id 1wgWxgVkQCAlaAB6MKU8-_TPAd4lvuK7n, SHA256 30a8c44d68f084a3a04f1ce36271b584e94f24383a17337595cc46cf2852876b). Extract only to a fresh test location. Use its `runner-adaptive` payload folder as LEGACY_DIR. Do not point this process at a live Founder workspace.

```
node build-fixture-release.mjs /absolute/LEGACY_DIR /absolute/NEW_FIXTURE_DIR
ASH_TEST_LEGACY=/absolute/LEGACY_DIR ASH_TEST_ALIGNED=/absolute/NEW_FIXTURE_DIR node --test release-controller.test.mjs
```

`build-fixture-release` reproduces the exact isolated alignment previously tested, using the team-reviewed candidate (a818e6bd67c3b34f9c359b5180d0ca9d734e11a612994ec292bc43be1a3dec75) and forwarder (edafaedfd36322c7cbacea3ff10f36274f522c19ad9133e1513c72d9efa2e6bb). Both manifests are independently pinned. Legacy fixture artifact SHA256 733d749783a26312a1ab8dfe8bdd2c8f54647c939e6253f6c334923905d66e9e; aligned fixture artifact SHA256 88e75963fd42646b189c2f689e88757ddd279b07073405ae4a10af7e05244be5. These are synthetic fixture artifacts, not final Tidy Studio acceptance.

## Results
16/16 new Node tests pass (see TAP). Real controller/worker/build/check/review fixture paths ran in both releases; release switch and restart preserved bindings. Additional tests cover cross-version output mismatch, tampering, duplicate job identity, forbidden arbitrary dispatch, orphan workspaces, interrupted reservations, symlinks and exact fresh build reproducibility. Synthetic role responses; 0 new Codex calls. Prior 245-engine and 53-team tests were not rerun in this phase; previous results remain in Handover rows 63–64. No candidate acceptance claim. Firefox, independent live HTML QA and actual site delivery remain outstanding.

## Next integration scope
Connect existing V3.1 team workflow and scoped native role adapter to the unified dispatcher with a release-specific capability/QA evidence gate, shared project/task state and trusted receipts. Only then integrate existing Management API and remote transport, one persistent entrypoint, updates/rollback, and Windows live acceptance. Reuse historical receipts as evidence; never migrate old live permits as new authorizations. Do not ask Founder to install another temporary Runner.
