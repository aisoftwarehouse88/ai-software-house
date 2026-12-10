# ASH-022 — RC4.6 Trusted Host Preflight (P02)

**Status: REVIEW CANDIDATE ONLY. P02 is not an instruction to execute until QA01 R04 has reviewed the new bytes. Windows Helper and Candidate execution NOT AUTHORIZED.**
Date: 2026-12-10 MYT. Review ID ASH-022-RCA-TRUST-001 / R04. Official account aisoftwarehouse88@gmail.com. QA01 R04 independent review pending. Actual host evidence pending. This packet is separate operational documentation, not a new release, executable script, or substitute for the reviewed TRUSTED-HOST-LAUNCH.md. RC4.6 is a minimal demonstrated compatibility repair; RC4.5 is frozen. No trust removal, policy change, elevation, profile/lease creation, login, Codex, provider, Native Dispatch or extra fees.

## Founder: 只做以下只读检查，不执行 Candidate

华语操作摘要：下载官方 ZIP，先在普通 Windows PowerShell 执行 A 的只读检查，成功才用 Explorer 解压至新的私人本地目录。然后执行 C 的只读资料收集，交回 A 的结果、C 的 JSON 以及 D 的简短来源说明。不要运行包内 BAT、Python 或 Helper，不要解除任何文件限制。发现 UNKNOWN/BLOCKED 时保留原状及输出，不用自行修复。

Use an ordinary, trusted, non-elevated Windows desktop shell, not an inherited Dot/Codex/Work terminal. If the Windows/PowerShell installation is not already trusted, stop before using it. Close other ASH/Codex/runner sessions normally; do not kill processes automatically. Download only the official frozen ZIP from [RC4.6 artifact link in R04 handover] . Do not run BAT, Python, or PS1 from the package. Do not unblock ZIP or files. Do not change Windows or personal Codex settings.

Use existing Windows PowerShell 5.1 from the native system directory, with NoProfile, without administrator elevation. On this previously observed C:\Windows installation the ordinary CMD invocation is `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile`. If that is not the trusted native OS location or if uncertain, stop. Built-in signature inspection can consult certificate trust services or caches; perform this metadata phase before the later offline POC interval. No network isolation claim. Do not run code from this packet as a downloaded script; inspect and paste only the plain read-only blocks into that ordinary trusted PowerShell console. The blocks deliberately never launch the candidate or Codex.

### A. Before extracting: verify downloaded archive

Paste the block below. When asked, enter the full path to the downloaded ZIP without surrounding quotes. It emits fixed labels only. If not MATCH and EXACT, stop. Require ARCHIVE_METADATA_ONLY=COMPLETE as well. If the ZIP was previously extracted, still verify the original and use a new workspace, not old files. Inspect archive/zone metadata before extraction. This step reads the archive, not any candidate program.

```powershell
& {
  $ErrorActionPreference='Stop'
  try {
    $z=Read-Host 'Full path to original RC4.6 ZIP (no quotes)'
    if($z -notmatch '^[A-Za-z]:\\' -or $z.Substring(2).Contains(':')){throw 'invalid_local_path'}
    if(([IO.DriveInfo]::new([IO.Path]::GetPathRoot($z))).DriveType -ne [IO.DriveType]::Fixed){throw 'not_fixed'}
    $parents=@();$d=[IO.Directory]::GetParent([IO.Path]::GetFullPath($z));while($null -ne $d){$parents+=$d.FullName;$d=$d.Parent};[array]::Reverse($parents)
    foreach($d in $parents){$di=Get-Item -LiteralPath $d -Force;if(!$di.PSIsContainer -or ([int]$di.Attributes -band [int][IO.FileAttributes]::ReparsePoint)){throw 'archive_ancestor'}}
    $item=Get-Item -LiteralPath $z -Force
    if($item.PSIsContainer -or ([int]$item.Attributes -band [int][IO.FileAttributes]::ReparsePoint)){throw 'invalid_file'}
    $hash=(Get-FileHash -LiteralPath $z -Algorithm SHA256).Hash.ToLowerInvariant()
    if($hash -ne '3f9d28a89535560fbb24323e34f49910837bf080a6db24d003bb479e16f0bc8b'){Write-Output 'ZIP_HASH=MISMATCH';return}
    Write-Output 'ZIP_HASH=MATCH'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $a=[IO.Compression.ZipFile]::OpenRead($z)
    try {
      $expected=@('README.txt','Start-ASH.bat','acl-only.py','config.toml','previous-windows-evidence.json','windows-profile-security.ps1','package-manifest.json')
      $names=@($a.Entries | ForEach-Object {$_.FullName})
      if($names.Count -ne 7 -or @($names|Sort-Object -Unique).Count -ne 7 -or @(Compare-Object ($expected|Sort-Object) ($names|Sort-Object) -CaseSensitive).Count -ne 0){throw 'archive_inventory'}
      Write-Output 'ZIP_INVENTORY=EXACT'
    } finally {$a.Dispose()}
    $streams=@(Get-Item -LiteralPath $z -Stream * -ErrorAction Stop)
    $zone=@($streams|Where-Object {$_.Stream -eq 'Zone.Identifier'})
    Write-Output ('ZIP_ZONE_PRESENT='+($zone.Count -eq 1))
    if($zone.Count -eq 1){$v=@(Get-Content -LiteralPath $z -Stream Zone.Identifier|Where-Object {$_ -match '^ZoneId=[0-4]$'});if($v.Count -eq 1){Write-Output ('ZIP_'+$v[0])}else{Write-Output 'ZIP_ZONE_ID=UNKNOWN'}}
    Write-Output 'ARCHIVE_METADATA_ONLY=COMPLETE'
  } catch {Write-Output 'ARCHIVE_METADATA_ONLY=UNKNOWN_OR_BLOCKED'}
}
```

### B. Prepare fresh extraction (not a candidate run)

Only after A passes: use Windows Explorer Extract All into a new, operator-controlled local fixed-volume private folder, not shared/UNC/OneDrive or an existing ASH runtime directory. No overwriting or relocating existing data. Keep all MOTW; never use an extraction method to intentionally strip it. If Explorer or security software blocks extraction, stop and report. The archive is seven flat regular entries, already verified in Development and QA01; local extraction remains unverified. If any path/permissions/provenance is uncertain, stop; do not change ACLs or ownership to force a pass. Keep the original ZIP. Do not place the report in the extracted folder (exact inventory required).

### C. Collect the bounded host metadata (single paste)

This block is prepared and statically inspected in Linux; it has not been parsed or executed by Windows PowerShell. It is metadata-only: no invocation of Python, candidate BAT/PS1, Codex or provider; it does not read credential/config values, DB or receipt contents. It uses Windows built-in commands, checks the known local install path from prior evidence, and emits JSON only. It may observe UNKNOWN for hardlinks or ADS (e.g. access denied; Windows PowerShell 5.1 has directory-stream limitations). Do not elevate to fix it. ACL checks are conservative raw DACL observations, not effective-access proof. Installed dependency provenance remains independently reviewable, not inferred from executable signatures. No raw paths, SID, ACL or environment values in the output. The evidence is point-in-time; never an execution grant.

```powershell
& {
 $ErrorActionPreference='Stop'
 $stage='HOST_ENVIRONMENT'
 $r=[ordered]@{schema=1;candidate='RC4.6-ACL-only';phase='P02_METADATA_ONLY';status='BLOCKED_PENDING_REVIEW';hostTrust='UNKNOWN';helperExecution='NOT_RUN';trustAuthorization='PENDING';nativeDispatch=$false;modelCalls=0;checks=[ordered]@{}}
 function Observe([string]$name,[scriptblock]$fn){try{$r.checks[$name]= & $fn}catch{$r.checks[$name]='UNKNOWN'}}
 function Hash([string]$p){(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
 function Plain([string]$p,[bool]$dir){$x=Get-Item -LiteralPath $p -Force; if(([int]$x.Attributes -band [int][IO.FileAttributes]::ReparsePoint) -or [bool]$x.PSIsContainer -ne $dir){throw 'path_type'}; $x}
 function Ancestors([string]$p){
   $x=[IO.Path]::GetFullPath($p);if($p -notmatch '^[A-Za-z]:\\' -or $x -notmatch '^[A-Za-z]:\\' -or $x.Substring(2).Contains(':')){throw 'path_type'}
   if(([IO.DriveInfo]::new([IO.Path]::GetPathRoot($x))).DriveType -ne [IO.DriveType]::Fixed){throw 'not_fixed'}
   $chain=@();while($x){$chain+= $x;$parent=[IO.Directory]::GetParent($x);if($null -eq $parent){break};$x=$parent.FullName}
   [array]::Reverse($chain);$chain
 }
 function AclObservation([string]$p,[bool]$dir,[bool]$os){
   $null=Plain $p $dir
   $a=Get-Acl -LiteralPath $p
   $raw=[System.Security.AccessControl.RawSecurityDescriptor]::new($a.GetSecurityDescriptorBinaryForm(),0)
   $trusted=@($sid,'S-1-5-18','S-1-5-32-544')
   if($os){$trusted+='S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'}
   if($null -eq $raw.DiscretionaryAcl -or $raw.Owner.Value -notin $trusted){return $false}
   $danger=0x50000000 -bor 0x000d0156
   foreach($ace in $raw.DiscretionaryAcl){
     if($ace -isnot [System.Security.AccessControl.CommonAce] -or $ace.IsCallback -or $ace.AceType -notin @([System.Security.AccessControl.AceType]::AccessAllowed,[System.Security.AccessControl.AceType]::AccessDenied)){return $false}
     if($ace.AceType -eq [System.Security.AccessControl.AceType]::AccessAllowed -and -not ([int]$ace.AceFlags -band [int][System.Security.AccessControl.AceFlags]::InheritOnly) -and $ace.SecurityIdentifier.Value -notin $trusted -and ([int64]$ace.AccessMask -band $danger)){return $false}
   };$true
 }
 function ChainObservation([string]$p){foreach($n in (Ancestors $p)){if(!(AclObservation $n $true $true)){return 'BLOCKED'}};'OBSERVED_NO_UNTRUSTED_WRITE_ACE'}
 function Signature([string]$p,[string]$expected){$s=Get-AuthenticodeSignature -LiteralPath $p; $publisher=$false;if($s.SignerCertificate){$publisher=$s.SignerCertificate.Subject -match $expected};[ordered]@{status=[string]$s.Status;expectedPublisherObserved=[bool]$publisher}}
 try {
   $identity=[Security.Principal.WindowsIdentity]::GetCurrent();$sid=$identity.User.Value;$principal=[Security.Principal.WindowsPrincipal]::new($identity)
   $r.checks.ordinaryUser= -not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
   $r.checks.powershellVersion51=($PSVersionTable.PSVersion.Major -eq 5 -and $PSVersionTable.PSVersion.Minor -eq 1)
   $r.checks.fullLanguage=($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage')
   $envPattern='^(OPENAI_|CODEX_|AZURE_OPENAI_|ANTHROPIC_API_KEY|NODE_OPTIONS$|NODE_PATH$|PYTHON|PSExecutionPolicyPreference$|__COMPAT_LAYER$|COR_|CORECLR_|DOTNET_STARTUP_HOOKS$|COMPLUS_)'
   $r.checks.alternateEnvironmentClear=(@(Get-ChildItem Env:|Where-Object {$_.Name -match $envPattern -and $_.Value}).Count -eq 0)
   $r.checks.policy=[ordered]@{};foreach($e in Get-ExecutionPolicy -List){$r.checks.policy[[string]$e.Scope]=[string]$e.ExecutionPolicy};$r.checks.effectivePolicy=[string](Get-ExecutionPolicy)
   if(!$r.checks.ordinaryUser -or !$r.checks.powershellVersion51 -or !$r.checks.fullLanguage -or !$r.checks.alternateEnvironmentClear -or $r.checks.policy.Count -ne 5 -or $r.checks.effectivePolicy -ne 'RemoteSigned' -or $r.checks.policy.CurrentUser -ne 'RemoteSigned' -or $r.checks.policy.MachinePolicy -ne 'Undefined' -or $r.checks.policy.UserPolicy -ne 'Undefined' -or $r.checks.policy.Process -ne 'Undefined' -or $r.checks.policy.LocalMachine -ne 'Undefined'){throw 'host_environment_blocked'}
   $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData);$userHome=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile);$common=[Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)
   $osDir=[Environment]::SystemDirectory;$ps=Join-Path $osDir 'WindowsPowerShell\v1.0\powershell.exe'
   $r.checks.knownFoldersMatch=[bool]($local -and $userHome -and $common -and $local -eq $env:LOCALAPPDATA -and $userHome -eq $env:USERPROFILE -and $common -eq $env:ProgramData -and $local.StartsWith($userHome.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase) -and $osDir -eq (Join-Path $env:SystemRoot 'System32') -and (Join-Path $PSHOME 'powershell.exe') -eq $ps)
   if(!$r.checks.knownFoldersMatch){throw 'known_folders'}
   $stage='EXTRACTION_ANCESTOR_ACL'
   $root=Read-Host 'Full path to NEW extracted folder (no quotes)'
   $r.checks.extractionAncestorAcl=ChainObservation $root
   if($r.checks.extractionAncestorAcl -ne 'OBSERVED_NO_UNTRUSTED_WRITE_ACE'){throw 'extraction_ancestors'}
   $stage='EXACT_INVENTORY'
   $pins=@{
     'README.txt'='9fd1358e367b3d05ab796eba8b61525c59c18a34fa8cb2295f109c33c58d25ed'
     'Start-ASH.bat'='d0156383c2ac531ced7ed7f2fd3a25d28fd5ae8df5693b3a832d13ad4f43f881'
     'acl-only.py'='b9bc7d18c44d33f62ede3eb7f3b6e5c412fe50755ac9203d29da005bdbb8c535'
     'config.toml'='3f126b1d992abf6b4563673e1e53fc5bf9a0f09fd8a3670e37a24e0f2ec16372'
     'package-manifest.json'='f122425f6dc556bb7bf499bdf30cbfe7a95e1c6ee35d1c7fbb101a38f251db85'
     'previous-windows-evidence.json'='d3b55b7e17d0ab17dff6a663e2152b0ffc1305c9e9c1c631b9ab21d28b43f12e'
     'windows-profile-security.ps1'='426dde4fc27b36029e523bc986148ea4ec4f6a2af537842472b98b5f734aba01'
   }
   $names=@(Get-ChildItem -LiteralPath $root -Force|ForEach-Object {$_.Name})
   $r.checks.exactInventory=($names.Count -eq 7 -and @(Compare-Object ($pins.Keys|Sort-Object) ($names|Sort-Object) -CaseSensitive).Count -eq 0)
   if(!$r.checks.exactInventory){throw 'inventory'}
   $r.checks.payloads=[ordered]@{}
   $stage='PAYLOAD_METADATA'
   foreach($name in ($pins.Keys|Sort-Object)){
     $p=Join-Path $root $name;$null=Plain $p $false
     $safe=AclObservation $p $false $true
     if(!$safe){throw 'file_acl'}
     $match=(Hash $p) -eq $pins[$name]
     if(!$match){$r.checks.payloads[$name]=@{hashMatch=$false};throw 'payload_hash'}
     $st=@(Get-Item -LiteralPath $p -Stream *)
     $onlyExpected=@($st|Where-Object {$_.Stream -notin @(':$DATA','Zone.Identifier')}).Count -eq 0
     $zone=@($st|Where-Object {$_.Stream -eq 'Zone.Identifier'});$zoneId='ABSENT'
     if($zone.Count -eq 1){$v=@(Get-Content -LiteralPath $p -Stream Zone.Identifier|Where-Object {$_ -match '^ZoneId=[0-4]$'});$zoneId=if($v.Count -eq 1){$v[0]}else{'UNKNOWN'}}
     $links='UNKNOWN'
     try{$fs=Join-Path $osDir 'fsutil.exe';$fSig=Signature $fs 'Microsoft';if($fSig.status -eq 'Valid' -and $fSig.expectedPublisherObserved){$list=@(& $fs hardlink list $p 2>$null);if($LASTEXITCODE -eq 0){$links=if($list.Count -eq 1 -and $list[0] -match '^\\'){'SINGLE_OBSERVED'}else{'BLOCKED_OR_UNKNOWN'}}}}catch{}
     $r.checks.payloads[$name]=@{hashMatch=$true;aclObserved=$safe;expectedStreamsOnly=$onlyExpected;zone=$zoneId;links=$links}
     if(!$onlyExpected -or $links -ne 'SINGLE_OBSERVED'){throw 'stream_or_link_uncertain'}
   }
   $stage='HELPER_SIGNATURE'
   $helper=Join-Path $root 'windows-profile-security.ps1'
   $hs=Get-AuthenticodeSignature -LiteralPath $helper;$r.checks.helperSignature=[string]$hs.Status # no publisher claim for unsigned project helper
   $r.checks.extractionDirectoryAds='UNKNOWN_PS51_DIRECTORY_STREAM_LIMIT' # do not infer from file ADS checks
   $stage='TOOL_METADATA'
   $python=Join-Path $local 'Programs\Python\Python314\python.exe'
   Observe 'pythonInstallAncestorAcl' {ChainObservation ([IO.Path]::GetDirectoryName($python))}
   Observe 'pythonExe' {if($r.checks.pythonInstallAncestorAcl -ne 'OBSERVED_NO_UNTRUSTED_WRITE_ACE'){throw 'acl'}; $null=Plain $python $false;if(!(AclObservation $python $false $true)){throw 'acl'};[ordered]@{hashMatch=((Hash $python) -eq '03168c01b7b7491423350e82c26fee71f35b43694d1319d3c668bda6903a0c38');signature=(Signature $python 'Python Software Foundation')}}
   Observe 'pythonCoreDll' {if($r.checks.pythonInstallAncestorAcl -ne 'OBSERVED_NO_UNTRUSTED_WRITE_ACE'){throw 'acl'};$p=Join-Path ([IO.Path]::GetDirectoryName($python)) 'python314.dll';$null=Plain $p $false;if(!(AclObservation $p $false $true)){throw 'acl'};[ordered]@{hash=(Hash $p);signature=(Signature $p 'Python Software Foundation')}}
   Observe 'powershellAncestorAcl' {ChainObservation ([IO.Path]::GetDirectoryName($ps))}
   Observe 'powershellExe' {if($r.checks.powershellAncestorAcl -ne 'OBSERVED_NO_UNTRUSTED_WRITE_ACE'){throw 'acl'};$null=Plain $ps $false;if(!(AclObservation $ps $false $true)){throw 'acl'};$sig=Signature $ps 'Microsoft';[ordered]@{signature=$sig;observedHash=(Hash $ps)}}
   $r.checks.osCoreDlls=[ordered]@{};foreach($n in @('kernel32.dll','advapi32.dll','shell32.dll','ole32.dll')){try{$p=Join-Path $osDir $n;$null=Plain $p $false;if(!(AclObservation $p $false $true)){throw 'acl'};$r.checks.osCoreDlls[$n]=Signature $p 'Microsoft'}catch{$r.checks.osCoreDlls[$n]='UNKNOWN'}}
   $r.checks.psModuleManifests=[ordered]@{};foreach($n in @('Microsoft.PowerShell.Management','Microsoft.PowerShell.Security','Microsoft.PowerShell.Utility')){try{$d=Join-Path $PSHOME ('Modules\'+$n);if((ChainObservation $d) -ne 'OBSERVED_NO_UNTRUSTED_WRITE_ACE'){throw 'acl'};$p=Join-Path $d ($n+'.psd1');$null=Plain $p $false;if(!(AclObservation $p $false $true)){throw 'acl'};$r.checks.psModuleManifests[$n]=@{hash=(Hash $p);signature=(Signature $p 'Microsoft')}}catch{$r.checks.psModuleManifests[$n]='UNKNOWN'}}
   $r.checks.pythonFullDependencyProvenance='UNKNOWN_REVIEW_REQUIRED';$r.checks.osAndModuleFullDependencyProvenance='UNKNOWN_REVIEW_REQUIRED'
   $stage='RUNNER_AND_STATE_METADATA'
   Observe 'otherKnownRunnerNamesClear' {@(Get-Process|Where-Object {$_.Id -ne $PID -and $_.ProcessName -match '^(codex(?:-.*)?|node|python(?:w|[0-9.]*)?|py|powershell|pwsh)$'}).Count -eq 0}
   Observe 'localAppDataAncestorAcl' {ChainObservation $local}
   Observe 'oldStateMetadataOnly' {
     $h=Join-Path $userHome 'AI-Software-House\unified-v1-acceptance';$state=Join-Path $h 'state';if((ChainObservation $h) -ne 'OBSERVED_NO_UNTRUSTED_WRITE_ACE' -or (ChainObservation $state) -ne 'OBSERVED_NO_UNTRUSTED_WRITE_ACE'){throw 'acl'}
     function Absent([string]$p){try{$null=Get-Item -LiteralPath $p -Force -ErrorAction Stop;return $false}catch [System.Management.Automation.ItemNotFoundException]{return $true}}
     $db=Join-Path $state 'release-control.sqlite';$null=Plain $db $false
     [ordered]@{oldLockAbsent=(Absent (Join-Path $h 'instance.lock'));walAbsent=(Absent ($db+'-wal'));shmAbsent=(Absent ($db+'-shm'));journalAbsent=(Absent ($db+'-journal'));pocLeaseAbsent=(Absent (Join-Path $local 'ASH-ACL-POC-lease'))}
   }
   $r.checks.offlineInterval='NOT_RUN';$r.checks.noConcurrentAccess='PENDING_OPERATOR_AND_REVIEWER';$r.checks.collection='COMPLETE_METADATA_ONLY'
 } catch {$r.checks.collection='UNKNOWN_OR_BLOCKED';$r.checks.remaining='NOT_RUN';$r.checks.failureStage=$stage;$kind=$_.Exception.GetType().Name;$r.checks.failureType=if($kind -cin @('InvalidCastException','UnauthorizedAccessException','ItemNotFoundException','IOException','RuntimeException','MethodInvocationException')){$kind}else{'OTHER'}}
 $r|ConvertTo-Json -Depth 8
}
```

### D. Reply with evidence only, then stop

Return A fixed lines and C JSON, plus these short operator facts (UNKNOWN is acceptable, never guess):
- Python installation source: python.org publisher-verified installer / previously documented trusted installation / UNKNOWN. If original installer is already available, report only its Authenticode status and expected publisher match using the same trusted OS tool; do not download/reinstall anything to satisfy this check. An executable hash or signed executable alone does not certify DLLs, standard library, or installation. A reviewer must assess provenance and the protected dependency paths; no auth-ready trust.
- Windows OS/PowerShell installation: existing known trusted Windows installation / UNKNOWN; any recent unexplained changes or third-party modified OS? YES/NO/UNKNOWN. The selected signatures and module manifest hashes are observations, not complete dependency proof. Review OS/component provenance and module dependency ACLs separately if evidence insufficient.
- Protected extraction and MOTW preserved: YES/NO/UNKNOWN. Confirm no sharing, redirected ancestor, other writer, or changed bytes. File streams are inspected; directory streams remain UNKNOWN on PS5.1 unless independently verified using an already trusted local OS facility. Do not use new executable or elevation; no guess or bypass. If ZIP has internet MOTW and extracted helper unexpectedly lacks it, BLOCKED pending explanation, never count that as trust.
- Ordinary local shell; all other ASH/Codex/runner jobs closed normally; no other process or person accessing old project state; ability to arrange a later offline one-shot interval: YES/NO/UNKNOWN for each. The process-name snapshot is not global exclusion; final offline interval NOT_RUN at this stage.

**Do not continue to verify-only, run Helper, modify MOTW, approve any trust action, execute Codex, or run POC based on this output.** Return evidence to Development for independent review. The current gate remains BLOCKED_PENDING_HOST_EVIDENCE. If any check is missing/UNKNOWN, stop at that boundary and preserve output; no blind retry, no new installation or elevation. Some legitimate Windows ACLs or hardlink listing permissions may block conservative checks; this is evidence to review, not permission to change ACL or policy. No automatic extraction/cleanup; the only permitted new writes are browser download and new Explorer extraction, plus optional saved redacted evidence outside candidate. Signature verification may cause incidental OS trust lookups; actual offline interval and policy must be rechecked before future launch. No personal paths, full certificate/ACL dumps, environment values, account details or credentials in shared output.

## Development / reviewer disposition

Review exact local metadata against frozen pins and QA01 conditions; verify actual protected extraction (including directory ADS when required), Python provenance/dependencies and OS/PowerShell module/dependency trust independently or keep UNKNOWN/BLOCKED. Do not convert operator statements or valid signatures into full host trust. If `fsutil hardlink list` refuses access, report UNKNOWN; do not elevate. Only a later turn after all prerequisites verified may request fresh explicit Founder exact-file trust and one-shot POC authorization. No automatic approval from R03. Proposed authorization must identify RC4.6 ZIP, manifest, bootstrap, exact helper hash, actual reviewed OS/Python pins, expected existing RemoteSigned policy, and single offline no-credential POC; forbid blanket trust, other file changes, policy changes, elevation, login, provider, native, charges, historical mutation and lease deletion. No trust operation/POC commands provided now. If policy blocks, preserve and seek separate authorized decision. Verify-only and actual POC NOT_RUN. Stage 2 remains locked.

References: exact QA01 R03 report https://docs.google.com/document/d/1tqG7sc8yPst_Y9fK5VX3dhAQvL-RtbIe/edit ; prior RC4.5 source and historical TRUSTED-HOST-LAUNCH.md https://drive.google.com/file/d/1lW7MHI74Xf-2YHD4JCwURAX05LQ_X-y5/view; RC4.6 source is linked in R04 handover . Microsoft Get-FileHash https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/get-filehash?view=powershell-5.1 ; Get-AuthenticodeSignature https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/get-authenticodesignature ; fsutil hardlink list https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/fsutil-hardlink ; directory stream caveat https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/get-item?view=powershell-7.2 .
