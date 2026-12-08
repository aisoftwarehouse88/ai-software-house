# ASH-020 — Final POC delivery and autonomy assessment
Date: 2026-12-08 MYT. Engineering verification: PASS (scoped POC). Founder acceptance: **pending**.

## Delivery
- Immutable Stillform staging: https://f84ab4cd.ash-stillform-staging.pages.dev/
- Deployed source `62a96436e2d14c9a758e27aa308f628d348c0192`; ASH-019 evidence baseline `bfe93b879171b7f8a5a4a577d61322e3ad30a804`.
- Prior verified results (not rerun): local browser QA 33/33 (15.56s), online browser QA 33/33 (12.45s), HTTP smoke 10/10, ten source hashes consistent. One synthetic defect repaired with one actual patch then 33/33 retest; original source unchanged. No production deployment.
- [Legacy report and per-role evidence](generated/report.md) and [machine-readable historical breakdown](generated/report.json) are retained, not overwritten. This closeout extends their usage coverage.

## Reporting acceptance
| Evidence | Result |
|---|---|
| Reporting core + real Windows Node wrapper | 21/21 PASS, exit 0; no generated content diff ignoring EOL |
| Native collector + child metadata validation | 21/21 PASS, actual Windows exit 0 |
| Historical reconciliation | 19/19 sessions / 21 historical records; no mismatches or unmatched |
| Native inventory | 23 sessions, 103 token events; zero duplicate IDs or exclusions |
| Bug fix history | Missing fixtures binding fixed; overly strict parent metadata validation fixed; user-facing PowerShell standalone else display error after exit 0 |
Evidence is Founder-provided real terminal output/screenshot; assistant has not accessed the local computer. The latest tested source is `eb346eaffa94d82bbb56fb64574051e4b9c0a460`. [Sanitized acceptance snapshot](closeout-evidence.json).

## Usage
| Metric | Native inventory |
|---|---:|
| Input (includes cache) | 3,052,338 |
| Cached input | 2,610,304 |
| Noncached input | 442,034 |
| Output (includes reasoning) | 61,142 |
| Reasoning | 3,077 |
| Total session snapshots | 3,113,480 |
| Known API-equivalent (22/23 sessions) | USD 1.38214972 |
| Actual charge | Unknown |
Historical matched subtotal 2,697,654; added observations 415,826. No additive double counting of the historical ledger. Known estimate uses dated DEC-014 rates; one mixed-model session unpriced. Cache and reasoning are subsets, not extra tokens.
| Scope (historical audited allocation) | Tokens | API-equivalent USD |
|---|---:|---:|
| Platform | 881,836 | 0.36058882 |
| FreshSpace | 1,475,256 | 0.5522112 |
| Stillform | 340,562 | 0.2443753 |
| Additional observations not finalized into scopes | 415,826 | 0.22497440 known, partial |
Additional observations: initial CLI 30,030 (mixed model), ASH-013 child candidate 25,090 (snapshot only), creative pilot 127,702, reference pilot 233,004. Four other child sessions agree with historical independent summaries. Parent lineage validation is not proof of no inherited token usage; new child remains provisional. Model context is not billing identity. Actual charges, quota attribution, ChatGPT authoring, ImageGen, complete per-job durations/attempts and all historical coverage remain unknown. No additional paid API invocation authorized in this closeout.

## Autonomy and UAT
AI performed design/development, delegation pilots and one actual repair proposal. Deterministic runners performed browser/smoke QA, patch validation/application/retest, source checks and reporting. Founder initiated local commands, provided results, approved visuals and staging credentials/account. Not an unattended request-to-delivery system; no invented autonomy percentage. Five static pages, mock form only, public preview; noindex is not privacy protection. No commercial full security/accessibility/performance audit; 77/100 prior subjective visual review, not aspirational 90+. UAT: open the immutable preview, check all five pages, mobile/desktop navigation and mock enquiry without real customer data; production approval separate.
## Closeout and next gate
ASH-020 satisfies scoped POC delivery/reporting evidence with limitations explicitly retained. Generic per-job metering, persistent reporting, quota controls, independent security and automation remain later tasks. Founder approval of this task report is required before any ASH-022 Phase A implementation. See [operating delegation](FOUNDER-OPERATING-POLICY.md). Preserve main and staging; no other projects modified.
