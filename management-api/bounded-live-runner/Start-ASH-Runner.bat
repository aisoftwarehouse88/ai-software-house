@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
title ASH Unified Runner - bounded live continuation
set "ASH_LAUNCHER_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; try { $b=Join-Path $env:ASH_LAUNCHER_DIR 'runner-live'; $m=Join-Path $b 'live-manifest.json'; if ((Get-FileHash -LiteralPath $m -Algorithm SHA256).Hash -ne '9d0b834d4e4f3396a09dfd58e805c1622cb42ba5b0801edb545f512775c7c251') { throw 'Live manifest mismatch' }; $v=Get-Content -LiteralPath $m -Raw | ConvertFrom-Json; foreach ($f in $v.files) { if ($f.name -notmatch '^[-a-zA-Z0-9_.]+$' -or $f.name -in @('.','..')) { throw 'Invalid manifest path' }; if ((Get-FileHash -LiteralPath (Join-Path $b $f.name) -Algorithm SHA256).Hash -ne $f.sha256) { throw 'Live file mismatch' } }; if (Test-Path Env:ASH_BRIDGE_TOKEN) { throw 'Existing ASH_BRIDGE_TOKEN detected' }; $env:ASH_LIVE_PIN='9d0b834d4e4f3396a09dfd58e805c1622cb42ba5b0801edb545f512775c7c251'; $null=Get-Command node -ErrorAction Stop; Write-Host 'Unified Runner: one bounded live continuation. Existing records will be preserved.'; $secret=Read-Host 'Existing official GitHub PAT (hidden)' -AsSecureString; $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret); try { $env:ASH_BRIDGE_TOKEN=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr); & node (Join-Path $b 'live-launch.mjs'); exit $LASTEXITCODE } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); Remove-Item Env:ASH_BRIDGE_TOKEN,Env:ASH_LIVE_PIN -ErrorAction SilentlyContinue } } catch { Write-Host ('STOP: '+$_.Exception.Message) -ForegroundColor Red; exit 1 }"
set "ASH_EXIT=%ERRORLEVEL%"
echo.
echo Unified Runner stopped. Exit code: %ASH_EXIT%
pause
exit /b %ASH_EXIT%
