@echo off
setlocal
cd /d "%~dp0"
set "ASH_CODEX_PROBE_OPT_IN="
echo === ASH-022 CODEX ADAPTER: FREE LOCAL REGRESSION ===
node --test test.mjs recovery.test.mjs integration.test.mjs zip.test.mjs codex.test.mjs adapter.test.mjs preflight.test.mjs
if errorlevel 1 (
 echo STOP: regression failed. No AI model called.
 pause
 exit /b 1
)
echo Regression PASS. Checking real Windows CLI version and login - NO AI model call.
node verify-preflight.mjs
if errorlevel 1 (
 echo STOP: preflight did not pass. Send the sanitized summary. No model called.
 pause
 exit /b 1
)
echo Preflight PASS. The next optional step uses ONE real Codex model call.
echo Confirm the authorized ChatGPT account, remaining allowance, zero paid credits and automatic reload OFF.
echo No API key, no customer data, no project source changes, no automatic retry.
choice /C YN /N /M "Proceed with one subscription smoke test? [Y/N] "
if not "%ERRORLEVEL%"=="1" (
 echo Model test skipped. No inference.
 pause
 exit /b 0
)
set "ASH_CODEX_PROBE_OPT_IN=CONFIRMED_ONE_PROBE"
node verify-live.mjs
set "RESULT=%ERRORLEVEL%"
set "ASH_CODEX_PROBE_OPT_IN="
echo Live verification exit code: %RESULT%
echo Send only this final status and sanitized usage result. Do not send credentials.
pause
exit /b %RESULT%
