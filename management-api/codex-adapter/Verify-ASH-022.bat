@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Node.js 22 or newer with node:sqlite required.
 pause
 exit /b 1
)
echo === ASH-022 LOCAL VERIFICATION ===
node --version
node --test test.mjs recovery.test.mjs integration.test.mjs zip.test.mjs codex.test.mjs
if errorlevel 1 (
 echo ASH Windows tests: FAIL. Send only the sanitized error summary.
 pause
 exit /b 1
)
echo ASH Windows tests: PASS
where codex >nul 2>nul
if errorlevel 1 (
 echo Codex CLI: not found on PATH
) else (
 echo Codex CLI: found on PATH. Account and quota still require verification. No model invocation.
)
echo No PAT or API key required. No existing project state touched.
pause
exit /b 0
