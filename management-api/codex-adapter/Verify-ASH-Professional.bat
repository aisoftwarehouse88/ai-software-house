@echo off
setlocal
cd /d "%~dp0"
set "ASH_PRO_OPT_IN="
echo === ASH-022 Professional Workflow - NO MODEL regression ===
node --test test.mjs recovery.test.mjs integration.test.mjs zip.test.mjs codex.test.mjs adapter.test.mjs preflight.test.mjs site-workflow.test.mjs dashboard.test.mjs professional.test.mjs
if errorlevel 1 (
 echo STOP: regression failed. No model called.
 pause
 exit /b 1
)
node verify-preflight.mjs
if errorlevel 1 (
 echo STOP: preflight failed. No model called.
 pause
 exit /b 1
)
if exist "professional-live-verification" (
 echo STOP: previous workspace exists. Preserve evidence. No model called.
 pause
 exit /b 1
)
echo Optional internal fictional site workflow: MAX THREE real model calls.
echo Confirm authorized ChatGPT account, remaining allowance, zero paid credits and automatic reload OFF.
echo No customer data, deployment, arbitrary commands, or automatic model retries.
choice /C YN /N /M "Proceed with up to three model calls? [Y/N] "
if not "%ERRORLEVEL%"=="1" (
 echo Skipped. No model called.
 pause
 exit /b 0
)
set "ASH_PRO_OPT_IN=CONFIRMED_THREE_ROLES"
node verify-professional.mjs
set "RESULT=%ERRORLEVEL%"
set "ASH_PRO_OPT_IN="
echo Live verification exit code: %RESULT%
echo Send only sanitized result. Do not send credentials.
pause
exit /b %RESULT%
