$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$live = Read-Host 'Allow ONE fixed professional workflow (max 3 subscription calls) during this session? Confirm authorized account, quota, zero credits and auto reload OFF. Type Y or N'
$secret = Read-Host 'Existing official repo fine-grained PAT (hidden)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
    $env:ASH_BRIDGE_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    Remove-Item Env:ASH_REMOTE_LIVE_OPT_IN -ErrorAction SilentlyContinue
    if ($live -ceq 'Y') { $env:ASH_REMOTE_LIVE_OPT_IN = 'CONFIRMED_THREE_ROLES' }
    node launch.mjs
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    Remove-Item Env:ASH_BRIDGE_TOKEN,Env:ASH_REMOTE_LIVE_OPT_IN -ErrorAction SilentlyContinue
}
