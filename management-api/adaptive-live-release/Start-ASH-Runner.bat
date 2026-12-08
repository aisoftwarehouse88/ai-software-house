@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
title ASH Unified Runner - adaptive website continuation
set "ASH_LAUNCHER_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; try { $b=Join-Path $env:ASH_LAUNCHER_DIR 'runner-adaptive'; $m=Join-Path $b 'adaptive-manifest.json'; if ((Get-FileHash -LiteralPath $m -Algorithm SHA256).Hash -ne 'e09c471c44aca8144e82d32f4ec82b47a0f11617146c35d9fcee1986c9789281') { throw 'Adaptive manifest mismatch' }; $v=Get-Content -LiteralPath $m -Raw | ConvertFrom-Json; foreach ($f in $v.files) { if ($f.name -notmatch '^[-a-zA-Z0-9_.]+$' -or $f.name -in @('.','..')) { throw 'Invalid manifest path' }; if ((Get-FileHash -LiteralPath (Join-Path $b $f.name) -Algorithm SHA256).Hash -ne $f.sha256) { throw 'Adaptive file mismatch' } }; if (Test-Path Env:ASH_BRIDGE_TOKEN) { throw 'Existing ASH_BRIDGE_TOKEN detected' }; $env:ASH_ADAPTIVE_PIN='e09c471c44aca8144e82d32f4ec82b47a0f11617146c35d9fcee1986c9789281'; $null=Get-Command node -ErrorAction Stop; Write-Host 'Unified Runner: one adaptive website continuation. Existing records will be preserved.'; $secret=Read-Host 'Existing official GitHub PAT (hidden)' -AsSecureString; $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret); try { $env:ASH_BRIDGE_TOKEN=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr); & node (Join-Path $b 'adaptive-launch.mjs'); exit $LASTEXITCODE } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); Remove-Item Env:ASH_BRIDGE_TOKEN,Env:ASH_ADAPTIVE_PIN -ErrorAction SilentlyContinue } } catch { Write-Host ('STOP: '+$_.Exception.Message) -ForegroundColor Red; exit 1 }"
set "ASH_EXIT=%ERRORLEVEL%"
echo.
echo Unified Runner stopped. Exit code: %ASH_EXIT%
pause
exit /b %ASH_EXIT%
