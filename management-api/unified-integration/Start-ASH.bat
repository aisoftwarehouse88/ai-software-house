@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (echo STOP: Node.js 22.16 or newer is required. & pause & exit /b 1)
node "%~dp0start-ash.mjs"
set "ASH_EXIT=%ERRORLEVEL%"
echo.
echo Exit code: %ASH_EXIT%
pause
exit /b %ASH_EXIT%
