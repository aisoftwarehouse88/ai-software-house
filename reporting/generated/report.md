# ASH-020 — Delivery and autonomy report

Baseline: `bfe93b879171b7f8a5a4a577d61322e3ad30a804`  
Deployed source: `62a96436e2d14c9a758e27aa308f628d348c0192`  
Preview: https://f84ab4cd.ash-stillform-staging.pages.dev/

## Delivery evidence

- local_qa: 33/33 PASS
- online_qa: 33/33 PASS
- smoke: 10/10 PASS
- repair: injected FAIL → one actual patch → 33/33 PASS
- source_maps_agree: 10
- original_unchanged: true
- local_seconds: 15.56
- online_seconds: 12.45
- production: not deployed

- [qa/evidence/stillform-http.json](../qa/evidence/stillform-http.json)
- [bugfix/evidence/qa-0/qa-report.json](../bugfix/evidence/qa-0/qa-report.json)
- [bugfix/evidence/qa-1/qa-report.json](../bugfix/evidence/qa-1/qa-report.json)
- [bugfix/evidence/loop-report.json](../bugfix/evidence/loop-report.json)
- [deployment/evidence/online-smoke.json](../deployment/evidence/online-smoke.json)
- [deployment/evidence/online-browser-qa.json](../deployment/evidence/online-browser-qa.json)

## Known measured usage (NOT a full project total)

| Metric | Known subtotal | Records with value |
|---|---:|---:|
| input | 2644168 | 21/21 |
| cached | 2283520 | 21/21 |
| output | 53486 | 21/21 |
| reasoning | 2833 | 20/21 |
| total | 2697654 | 21/21 |
| api_equivalent_usd | 1.15717532 | 21/21 |
| actual_charge_usd | UNKNOWN | 0/21 |

| Scope | Recorded total tokens | API-equivalent USD |
|---|---:|---:|
| freshspace | 1475256 | 0.5522112 |
| platform | 881836 | 0.36058882 |
| stillform | 340562 | 0.2443753 |

Cached input is included in input; reasoning is included in output. No double counting. Reference rates dated 2026-12-07; estimates are not actual charges. unknown; no additional spend authorized; free plan observed previously; no invoice verification. Source-kind coverage: direct_cli: 1; historical_cli_summary: 5; historical_native_summary: 15. Full per-role/model/record breakdown in report.json.

## Missing coverage

- ASH-010 basic response usage not collected
- ASH-013 BA child usage absent; failed attempt possible uncollected child usage
- Native raw response logs underlying historic aggregates not available in inspected Drive folders or verified Git tree; summary-only dedup based on historical audit
- FreshSpace V2 and Stillform CLI native effective model/response-level evidence pending
- FreshSpace and Stillform visual/ImageGen usage unknown
- ChatGPT authoring/review usage, historical credit debits, subscription allocation and invoice-level incremental charges unknown
- Exact count of Founder interventions and total elapsed project time not captured

## Autonomy / UAT

### ai

- Codex native BA delegation and independent developer/QA pilot
- FreshSpace design/development and failed visual-to-code attempt
- Business Consultant and PM standalone pilots
- Stillform developer generated five-page website; visual design proposal AI-assisted
- One actual Luna-configured repair patch proposal; model identity native unverified
- ChatGPT prepared scripts and CSS refinements; not a deployed agent

### deterministic

- Frozen acceptance and source integrity checks
- Independent local and online browser QA; HTTP smoke
- Bug controller validates and applies bounded patch; deterministic retest
- Wrangler staging deployment commands and Git evidence/versioning
- ASH-020 report arithmetic and evidence checks

### founder

- Initial local environment and Codex sign-in/approval
- Started bounded PowerShell/Codex commands and supplied screenshots/files/logs
- Visual review, reference/asset approval and prototype acceptance
- Cloudflare account verification, scoped token creation and masked entry
- Started local QA/repair/deployment and online QA runs

### limitations

- Staged human-triggered execution, not one unattended request-to-delivery run
- No percentage autonomy asserted without a complete event denominator
- Prototype only: five static pages, simulated form, no backend/payment/login/database
- Public preview; noindex is not access control; no production deployment
- No full accessibility/security/performance/commercial visual audit; 90+ aspirational, not certified
- Generic QA and repair, durable state, management UI, hard quota control and cross-client isolation pending

### uat

- Open the immutable staging URL and review all five pages
- Check desktop/mobile navigation, service links and mock enquiry; do not enter real customer data
- Confirm branding, content, accessibility and actual commercial requirements before production approval

## Provenance

https://docs.google.com/spreadsheets/d/188OIT4jT0pIerTWEANq_XAm-djDkTu8D68AVSw7RRMQ/edit

Only repair CLI re-read directly; historical summary rows are previously audited records. No native raw parser claimed. Native normalized response input requires trusted thread/response IDs; replacing a historical aggregate requires removing its overlapping rows.
