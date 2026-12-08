@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0Start-ASH-Persistent-Runner.ps1"
pause
