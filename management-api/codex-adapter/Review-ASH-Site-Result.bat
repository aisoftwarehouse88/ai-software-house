@echo off
setlocal
cd /d "%~dp0"
if not exist "site-live-verification\sanitized-result.json" (
 echo Copy the completed site-live-verification folder from the previous package into this NEW folder first.
 echo Do not move or overwrite the original result. No model call.
 pause
 exit /b 1
)
if not exist "site-live-verification\control.sqlite" (
 echo STOP: copied database missing.
 pause
 exit /b 1
)
echo Review-only UI. Uses the COPY of the previous result. No AI or task dispatch.
node server.mjs "%~dp0site-live-verification" --review
pause
