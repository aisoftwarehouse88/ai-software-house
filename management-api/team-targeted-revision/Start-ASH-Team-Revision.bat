@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
title ASH Team Targeted Revision v3 - isolated proposal only
set "ASH_TEAM_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; try { $b=$env:ASH_TEAM_DIR; $m=Join-Path $b 'team-manifest.json'; if ((Get-FileHash -LiteralPath $m -Algorithm SHA256).Hash -ne '72e0465e978252cd4e338b8e5b0ac5bf93a76c06c3730e7737570dcb4d45cf8d') { throw 'Team manifest mismatch' }; $v=Get-Content -LiteralPath $m -Raw | ConvertFrom-Json; foreach ($f in $v.files) { if ($f.name -notmatch '^(?:(?:engine|evidence)/)?[-a-zA-Z0-9_.]+$' -or ($f.name -split '/') -contains '..' -or ($f.name -split '/') -contains '.') { throw 'Invalid manifest path' }; if ((Get-FileHash -LiteralPath (Join-Path $b $f.name) -Algorithm SHA256).Hash -ne $f.sha256) { throw 'Team file mismatch' } }; if (Test-Path Env:ASH_BRIDGE_TOKEN) { throw 'Existing ASH_BRIDGE_TOKEN detected' }; $env:ASH_TEAM_PIN='72e0465e978252cd4e338b8e5b0ac5bf93a76c06c3730e7737570dcb4d45cf8d'; $null=Get-Command node -ErrorAction Stop; Write-Host 'Targeted revision v3. Original Runner remains unchanged. No GitHub PAT required.'; & node (Join-Path $b 'revision-launch.mjs'); exit $LASTEXITCODE } catch { Write-Host ('STOP: '+$_.Exception.Message) -ForegroundColor Red; exit 1 }"
set "ASH_EXIT=%ERRORLEVEL%"
echo.
echo Team proposal phase stopped. Exit code: %ASH_EXIT%
pause
exit /b %ASH_EXIT%
