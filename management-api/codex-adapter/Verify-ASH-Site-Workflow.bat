@echo off
setlocal
cd /d "%~dp0"
set "ASH_SITE_OPT_IN="
echo === ASH-022 synthetic site workflow: regression ===
node --test test.mjs recovery.test.mjs integration.test.mjs zip.test.mjs codex.test.mjs adapter.test.mjs preflight.test.mjs site-workflow.test.mjs
if errorlevel 1 (
 echo STOP: regression failed. No model called.
 pause
 exit /b 1
)
node verify-preflight.mjs
if errorlevel 1 (
 echo STOP: CLI preflight failed. No model called.
 pause
 exit /b 1
)
if exist "site-live-verification" (
 echo STOP: verification directory already exists. Preserve evidence. Do not rerun.
 pause
 exit /b 1
)
echo One synthetic website-content inference only. Confirm authorized ChatGPT account, allowance, zero paid credits, auto reload OFF.
echo No customer data, arbitrary shell payload, production deployment or model retry.
choice /C YN /N /M "Proceed with one model call? [Y/N] "
if not "%ERRORLEVEL%"=="1" (
 echo Skipped. No model called.
 pause
 exit /b 0
)
set "ASH_SITE_OPT_IN=CONFIRMED_ONE_SITE"
node verify-site.mjs
set "RESULT=%ERRORLEVEL%"
set "ASH_SITE_OPT_IN="
echo Live verification exit code: %RESULT%
echo Send final sanitized summary only. No credentials.
pause
exit /b %RESULT%
