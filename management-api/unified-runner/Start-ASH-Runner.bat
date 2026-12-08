@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
title ASH Unified Runner - Fixture-only migration
set "ASH_LAUNCHER_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; try { $b=Join-Path $env:ASH_LAUNCHER_DIR 'runner-bootstrap'; $m=Join-Path $b 'bootstrap.json'; if ((Get-FileHash -LiteralPath $m -Algorithm SHA256).Hash -ne '6ebf745c18a6a89f8e7a90f657f567d5fd4d23137a82e214acc703ba90a22062') { throw 'Bootstrap manifest mismatch' }; $v=Get-Content -LiteralPath $m -Raw | ConvertFrom-Json; foreach ($f in $v.files) { if ($f.name -ne 'payload/release.json' -and ($f.name -notmatch '^[-a-zA-Z0-9_.]+$' -or $f.name -in @('.','..'))) { throw 'Invalid manifest path' }; if ((Get-FileHash -LiteralPath (Join-Path $b $f.name) -Algorithm SHA256).Hash -ne $f.sha256) { throw 'Bootstrap file mismatch' } }; if (Test-Path Env:ASH_BRIDGE_TOKEN) { throw 'Existing ASH_BRIDGE_TOKEN detected' }; $env:ASH_RELEASE_PIN='20bd80d4b4a7aa72075424b8612fc0c88411e90da81b07ffa085171493d0efc7'; $null=Get-Command node -ErrorAction Stop; Write-Host 'Unified Runner: fixture-only, zero model calls. Existing records will be checked, not reset.'; $secret=Read-Host 'Existing official GitHub PAT (hidden)' -AsSecureString; $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret); try { $env:ASH_BRIDGE_TOKEN=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr); & node (Join-Path $b 'unified-launch.mjs'); exit $LASTEXITCODE } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); Remove-Item Env:ASH_BRIDGE_TOKEN,Env:ASH_RELEASE_PIN -ErrorAction SilentlyContinue } } catch { Write-Host ('STOP: '+$_.Exception.Message) -ForegroundColor Red; exit 1 }"
set "ASH_EXIT=%ERRORLEVEL%"
echo.
echo Unified Runner stopped. Exit code: %ASH_EXIT%
pause
exit /b %ASH_EXIT%
