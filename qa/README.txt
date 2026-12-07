ASH-017 QA Runner V0.1 — Stillform fixture pilot
Python 3.10+; tested with Python 3.13, Playwright 1.57.0 and system Chromium on Linux.
Run only against trusted fictional static-site fixture, not arbitrary client code.
Usage:
 python qa_runner.py --site PATH_TO_SITE --out NEW_OUTPUT_FOLDER --browser PATH_TO_BROWSER_EXE --mode http
The default HTTP mode uses a temporary server bound to loopback only. Browser requests are intercepted and restricted to existing fixture files. No model/API calls. The program does not install dependencies, modify source files, or perform deployment. Existing output folders are rejected.
If Playwright is missing, use an isolated Python virtual environment and install playwright==1.57.0; installation needs internet access. The Windows Edge executable option still needs validation on the actual host.
Modes: http (real local URL navigation); inline (partial diagnostic only). Exit codes: 0 PASS, 1 FAIL, 2 BLOCKED, 3 PARTIAL. Reports include hashes, counts, and per-test evidence. Infrastructure setup failures may terminate before report creation. No automated remediation or production security/a11y certification.
Evidence: inline 32 PASS + 1 NOT_RUN; intentional broken anchor FAIL; intentional mock-disclosure defect FAIL; actual loopback HTTP BLOCKED by browser policy in this environment. Do not claim end-to-end verification yet.
