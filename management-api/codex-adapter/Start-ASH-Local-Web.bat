@echo off
setlocal
cd /d "%~dp0"
echo Synthetic workspace only. Do not enter client data or GitHub/API tokens.
node server.mjs
pause
