@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
title ASH Professional Workflow - One-time Recovery
node -e "const f=require('node:fs'),c=require('node:crypto');const h=b=>c.createHash('sha256').update(b).digest('hex');const b=f.readFileSync('native-repair-manifest.json');if(h(b)!=='a77c9844502b01e752b1b5e7d2fea2855804b08595337d9ccfed3ac21228d9fc')process.exit(1);for(const x of JSON.parse(b).files){if(!/^[-a-zA-Z0-9_.]+$/.test(x.name)||h(f.readFileSync(x.name))!==x.sha256)process.exit(2)}console.log('Recovery patch integrity PASS')"
if errorlevel 1 goto stop
node recover-professional.mjs
set "ASH_EXIT=%ERRORLEVEL%"
echo.
echo Recovery exited with code %ASH_EXIT%. Do not retry a reserved recovery.
pause
exit /b %ASH_EXIT%
:stop
echo STOP: patch integrity or Node check failed. No Codex model call.
pause
exit /b 1
