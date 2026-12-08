@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Node.js 22 or later is required.
 pause
 exit /b 1
)
node --test test.mjs recovery.test.mjs
set "CODE=%ERRORLEVEL%"
echo.
echo Test exit code: %CODE%
pause
exit /b %CODE%
