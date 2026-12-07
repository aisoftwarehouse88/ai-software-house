ASH-018 V0.1 — isolated automatic repair pilot
Verified inputs: original Stillform site, ASH-017 QA Runner V0.1, Windows HTTP report.
This is a deliberately narrow synthetic broken-anchor test, not general autonomous repair.
The controller injects one bad href in a fresh copy, invokes the unchanged QA runner,
passes a short QA error + relevant HTML line to Codex Luna Low (read-only), validates
structured JSON, applies one scoped patch, reruns full HTTP QA and verifies exact
baseline recovery. Original source must remain unchanged. No Git or deployment.
One repair invocation maximum, 90s model subprocess timeout; no hard token cap or
preflight quota estimator. Subscription allowance use is recorded, not a fee estimate.
No external API credential configuration permitted. No paid services or subagents.
FAIL/BLOCKED/PARTIAL/invalid output stops; no automatic retry of tool/infra failures.
Run on the Windows host using the previous QA venv, installed Edge and native codex.exe.
Usage: python bugfix_controller.py --site PATH --runner PATH --baseline-report PATH
 --browser PATH --codex PATH --out NEW_DIRECTORY
Read loop-report.json and individual qa-*/qa-report.json; repair-1/ contains JSONL,
structured reply, schema, stderr and usage when available. Keep evidence outside site.
Exit 0 PASS, 1 FAIL, 2 BLOCKED, 4 LIMIT; preflight argument errors also exit 2.
Unit tests: set ASH_FIXTURE_SITE and ASH_QA_RUNNER to verified inputs, then run
python test_controller.py. Mock adapters only simulate success/limit branches; one
actual static QA mutation test is included. Actual Codex dispatch and real HTTP retest
must be validated on the local host. A failed run should not be automatically repeated.
