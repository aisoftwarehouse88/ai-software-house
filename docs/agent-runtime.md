# ASH-013 — Agent runtime configuration

Baseline: ASH-AR-001 V1.0; ASH-TA-001 V1.0; DEC-011/012/013. Official account: aisoftwarehouse88@gmail.com.

Primary CTO is the Codex session at repository root, configured by AGENTS.md and .codex/config.toml. Six specialists are native Codex custom agents in .codex/agents. Other nine roles remain catalog entries, not yet provisioned. Idle roles are not processes. Initial model/effort is deliberately the only tested parent combination, Sol Medium; architect/reviewer preferred High must be tested before use. Astra, Terra, Luna and automated routing are future eligibility tests, not enabled fallbacks. Native role files are individually editable; admin UI and policy enforcement remain later tasks.

Security: native agents inherit parent permissions; role instructions are NOT an independent sandbox. Smoke test in read-only mode. Real developer writes and QA independent checks require explicitly separated scoped execution in ASH-014. Do not expose credentials, activate paid usage, merge or deploy. Project config only loads when project is trusted; check exact repo path before trusting. The CLI version on Founder PC is 0.174.0; actual support of settings and agent discovery must be verified there.

Validation: run node scripts/check-agent-config.mjs from repo root. This checks the repository's intentionally simple TOML subset, role mapping and model fields; it is not a substitute for Codex loading or actual execution. Then launch Codex in read-only sandbox using the verified subscription model and ask it to spawn one business_analyst for a tiny analysis; inspect actual spawn/wait events and output, not just its text. Save JSONL separately from the repo and record measured usage where exposed. No claims of per-child attribution until tested. No application changes in ASH-013; ASH-014 tests a real task and independent QA.

Official configuration sources (reviewed 2026-12-06):
- https://learn.chatgpt.com/docs/agent-configuration/subagents
- https://learn.chatgpt.com/docs/agent-configuration/agents-md
- https://learn.chatgpt.com/docs/config-file/config-basic
