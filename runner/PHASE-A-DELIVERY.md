# ASH-022 Phase A — Local Runner POC acceptance report
2026-12-08 MYT. Phase A engineering verified for bounded task/result transport; Founder acceptance pending. Full ASH-022 remains In Development.
 
## Result
The official private GitHub issue #1 served as a task queue. Founder created a scoped fine-grained PAT (Issues read/write, Metadata read-only; selected project repo; expiry 2027-03-08 per setup screenshot) and launched a pinned Windows worktree. No token value was collected. GitHub REST readback confirms three results:
| Task | Action | Result | MYT |
|---|---|---|---|
| ash022-poc-001 | health_check | PASS, win32, Node 26 | 18:11:53 |
| ash022-poc-002 | native_selftest | 21/21 PASS | 18:11:54 |
| ash022-poc-003 | native_selftest, dispatched after connection | 21/21 PASS | 18:12:43 |
Third job posted 18:12:38, result returned five seconds later. Three unique result comments, no failures or duplicate results in observed sample. Native synthetic tests only, not real log ingestion. Earlier 18/18 runner tests recorded in README; no new independent replay in this closeout. No extra paid API calls initiated.
 
## Evidence
[Queue](https://github.com/aisoftwarehouse88/ai-software-house/issues/1); [sanitized REST evidence](phase-a-evidence.json). Pinned source f299ef3b333c5ed6e90ab06465bf4cd1b2a35014; main remains unchanged. No cloud resource or deployment.
 
## Boundaries and next steps
Only two fixed actions. No arbitrary PowerShell, Codex CLI, raw logs, general build/QA or automatic code update. Same account author verification is not machine attestation; live network retry, cancellation and restart behavior were not exercised in this run (earlier mocked tests only). Single local runner, 10-minute nominal watch, no continuous service, token provided per launch, no verified secure persistent credential store or rotation. Ordinary Chat requires a user turn to inspect results; no autonomous ongoing reasoning. No ability to independently read local files. Future security review must consider Windows user permissions, trusted code pins, queue author identity, token scope, replay/state, audit, limits and task-specific execution isolation before expanding privileges.
 
DEC-018 gate: stop after this Phase A report and obtain Founder approval before ASH-021. Full ASH-022 acceptance requires remaining API/intake/runner functionality after architecture/UI decisions. Credential dashboard/expiry notification through ASH only per DEC-021; no ChatGPT scheduled task.
