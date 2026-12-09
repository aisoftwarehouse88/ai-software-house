# AI Software House — Agent operating model (DEC-030)

Founder confirmed: a normal software house should not involve CTO/Architect in every routine change. Approved direction, implemented for the fixed ASH-022 targeted-revision incident first; general management-platform rollout is pending.

## Responsibility and decision rights

| Role | Normal responsibilities | When to involve / not involve |
|---|---|---|
| Founder | Business objective, budget, scope, UAT and production authority | Approval for extra spend, material scope change, high-risk operation or production per existing governance. Not routine technical steps. |
| AI CTO (AGT-001) | Founder-facing technical advisory, major technology/architecture decisions, cost/security/quality tradeoffs, escalations | At intake only where decision is needed; major risk/scope/budget/security exception, unresolved technical escalation; not routine issue dispatch, routine implementation, local re-review, reporting, or every task closure. |
| PM / Workflow Controller | Maintain queue, dependencies, checkpoints, SLA/deadline, receipt reconciliation, stage gates, status and reports | Deterministic scheduling, retries, gates and reports in code first. Use AI PM/BA only where ambiguity or coordination requires judgment; no permanent model calls. Founder still communicates through CTO-facing interface. |
| Solution Architect (AGT-003) | Architecture boundaries, design contracts, cross-module changes, independent RCA / mentor | Initial architecture only when justified; capability/design conflict or material change; same defect after three unsuccessful repairs triggers independent RCA before another repair. Not ordinary CSS, UI or local code defects. |
| Business Analyst / UI-UX | Scope, acceptance criteria and product/design changes | At intake or when requirements/design are ambiguous or changed; approved artifacts reused. |
| Developer (AGT-005 for frontend; others on demand) | Implement and repair within approved scope; raise concrete blockers and suggest alternatives | Owner of local fixes; work against exact revision and acceptance criteria; no bypass of review, deployment or spend gates. |
| Independent Code Reviewer (AGT-011) | Assess diff, safety, compatibility, requirements; accept for testing or request revision | Route local findings to Developer with stable defect IDs; escalate architectural/scope issues. Independent context/session. |
| QA Engineer (AGT-010) | Test design, regression/acceptance checks and defect evidence | Deterministic test runner executes tests where permitted; QA analyzes failures and results; test plan is not execution. Local issues go to Developer and require fresh review. |
| Other specialists | Backend, database, mobile, AI, security, DevOps, SEO/AEO/GEO, research, writing | Activate only when requirements or risk justify; do not require each role on every project. |

## Routing rules

Normal approved task: Controller -> Developer -> independent Review -> QA -> deterministic tests -> report. Local defects: Developer -> Reviewer again -> QA, preserving candidate version and finding IDs. Architecture/contract/security/scope blocker: stop affected path, request independent Architect/RCA or CTO decision as appropriate; routine work need not wait if independent. After 3 unsuccessful repairs of the same verified defect, independent RCA is required before further repair; a new plan needs new evidence/progress. No blind reset, no universal cumulative token/call cap, bounded phases and no paid fallback. Preserve earlier DEC-028 safety/approval gates and DEC-029 team-owned engineering. No production deployment or privilege expansion without required authorization.

## Context management

Persist complete evidence and original decisions. Give each role only the task contract, exact candidate identity and relevant evidence: Developer current candidate + specific findings/approved plan; Reviewer current candidate + original baseline + findings; QA candidate + test rubric, design/page and accepted review. Structured summary and stable finding IDs instead of a long unstructured message. Exact bounded patches applied as data, not model-generated executable shell commands. Unknown/missing context should escalate or request more evidence; do not guess. General context retrieval, patch diff generation for arbitrary repositories and native persistent remote orchestration remain future integration tasks.

## V3 implementation boundary

For the exact pinned incident, deterministic controller replaces routine PM/CTO closure; roles actually eligible for new calls are only Developer, Reviewer, QA. Architect/CTO escalation is an explicit pause, not an automated call in this version. Existing approved plan is retained, not reapproved per minor edit. Fixed one-file patch scope; independent review and mandatory QA plan bound to exact candidate hash. Candidate remains text; no actual QA execution, website delivery, automatic framework modification or production. Broader routing for arbitrary projects and independent RCA integration must be separately verified before declaring production readiness.
