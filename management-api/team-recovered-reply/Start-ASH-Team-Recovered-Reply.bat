@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
title ASH Team Recovered Reply V3.1 - isolated proposal only
set "ASH_TEAM_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; try { $b=$env:ASH_TEAM_DIR; $m=Join-Path $b 'team-manifest.json'; if ((Get-FileHash -LiteralPath $m -Algorithm SHA256).Hash -ne '695fbb4e537ab150b3595e6162219efeea82e59bf01a52edf18adf6692a41feb') { throw 'Team manifest mismatch' }; $v=Get-Content -LiteralPath $m -Raw | ConvertFrom-Json; foreach ($f in $v.files) { if ($f.name -notmatch '^(?:(?:engine|evidence)/)?[-a-zA-Z0-9_.]+$' -or ($f.name -split '/') -contains '..' -or ($f.name -split '/') -contains '.') { throw 'Invalid manifest path' }; if ((Get-FileHash -LiteralPath (Join-Path $b $f.name) -Algorithm SHA256).Hash -ne $f.sha256) { throw 'Team file mismatch' } }; if (Test-Path Env:ASH_BRIDGE_TOKEN) { throw 'Existing ASH_BRIDGE_TOKEN detected' }; $env:ASH_TEAM_PIN='695fbb4e537ab150b3595e6162219efeea82e59bf01a52edf18adf6692a41feb'; $null=Get-Command node -ErrorAction Stop; Write-Host 'Recovered reply V3.1. Original Runner remains unchanged. No GitHub PAT required.'; & node (Join-Path $b 'revision-launch.mjs'); exit $LASTEXITCODE } catch { Write-Host ('STOP: '+$_.Exception.Message) -ForegroundColor Red; exit 1 }"
set "ASH_EXIT=%ERRORLEVEL%"
echo.
echo Team proposal phase stopped. Exit code: %ASH_EXIT%
pause
exit /b %ASH_EXIT%
