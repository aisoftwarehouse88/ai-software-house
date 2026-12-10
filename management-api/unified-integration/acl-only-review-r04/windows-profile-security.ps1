# ACL-only local read-only verifier. Must execute via -File, under existing policy.
param([Parameter(Mandatory=$true)][ValidateSet('parents','lease','empty','configured')][string]$Stage,
      [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')][string]$Attempt)
$ErrorActionPreference='Stop'
$PSModuleAutoLoadingPreference='None'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
$r=[ordered]@{schema=1;stage=$Stage;status='BLOCKED';code='host_policy';localPolicyPresenceClear=$false;aclVerified=$false}
try {
  # Resolve only fixed OS module manifests, never a user-provided module path.
  foreach($module in @('Microsoft.PowerShell.Management','Microsoft.PowerShell.Security','Microsoft.PowerShell.Utility')) {
    $moduleDir=[IO.Path]::Combine($PSHOME,'Modules',$module)
    $modulePath=[IO.Path]::Combine($moduleDir,$module+'.psd1')
    foreach($p in @($moduleDir,$modulePath)){if(([int]([IO.File]::GetAttributes($p)) -band [int][IO.FileAttributes]::ReparsePoint) -ne 0){throw 'module_path'}}
    Import-Module -Name $modulePath -ErrorAction Stop
  }
  if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1 -or $ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage'){throw 'host_policy'}
  $pol=@{};foreach($entry in Microsoft.PowerShell.Security\Get-ExecutionPolicy -List){$pol[[string]$entry.Scope]=[string]$entry.ExecutionPolicy}
  if($pol.Count -ne 5 -or $pol.CurrentUser -ne 'RemoteSigned' -or $pol.MachinePolicy -ne 'Undefined' -or $pol.UserPolicy -ne 'Undefined' -or $pol.Process -ne 'Undefined' -or $pol.LocalMachine -ne 'Undefined'){throw 'host_policy'}
  if((Microsoft.PowerShell.Security\Get-ExecutionPolicy) -ne 'RemoteSigned'){throw 'host_policy'}
  $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
  $common=[Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)
  $userHome=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  if(!$local -or !$common -or !$userHome -or $local -ne $env:LOCALAPPDATA -or $common -ne $env:ProgramData -or $userHome -ne $env:USERPROFILE -or !$local.StartsWith($userHome.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'known_folders'}
  $id=[System.Security.Principal.WindowsIdentity]::GetCurrent();$sid=$id.User.Value
  $trusted=@($sid,'S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464') # TrustedInstaller for OS ancestors only
  $privateTrusted=@($sid,'S-1-5-18','S-1-5-32-544')
  $danger=([int64][System.Security.AccessControl.FileSystemRights]::Write -bor [int64][System.Security.AccessControl.FileSystemRights]::Delete -bor [int64][System.Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [int64][System.Security.AccessControl.FileSystemRights]::ChangePermissions -bor [int64][System.Security.AccessControl.FileSystemRights]::TakeOwnership)
  function checkPath([string]$p,[bool]$directory,[bool]$private){
    $attrs=[IO.File]::GetAttributes($p)
    if(([int]$attrs -band [int][IO.FileAttributes]::ReparsePoint) -or ([bool]([int]$attrs -band [int][IO.FileAttributes]::Directory) -ne $directory)){throw 'path_type'}
    $a=Microsoft.PowerShell.Security\Get-Acl -LiteralPath $p
    $raw=[System.Security.AccessControl.RawSecurityDescriptor]::new($a.GetSecurityDescriptorBinaryForm(),0)
    if($private){$allowedOwners=@($sid)}else{$allowedOwners=$trusted}
    if($null -eq $raw.DiscretionaryAcl -or $a.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -notin $allowedOwners){throw 'acl_invalid'}
    if($private -and $directory -and !$a.AreAccessRulesProtected){throw 'acl_invalid'}
    $full=$false
    foreach($ace in $raw.DiscretionaryAcl){
      if($ace -isnot [System.Security.AccessControl.CommonAce] -or $ace.IsCallback -or $ace.AceType -notin @([System.Security.AccessControl.AceType]::AccessAllowed,[System.Security.AccessControl.AceType]::AccessDenied)){throw 'acl_unsupported'}
      $who=$ace.SecurityIdentifier.Value
      $inheritOnly=([int]$ace.AceFlags -band [int][System.Security.AccessControl.AceFlags]::InheritOnly) -ne 0
      if($private -and ($ace.AceType -ne [System.Security.AccessControl.AceType]::AccessAllowed -or $who -notin $privateTrusted)){throw 'acl_invalid'}
      if(!$private -and !$inheritOnly -and $ace.AceType -eq [System.Security.AccessControl.AceType]::AccessAllowed -and $who -notin $trusted -and ([int64]$ace.AccessMask -band ($danger -bor 0x50000000))){throw 'unsafe_ancestor'}
      if($private -and !$inheritOnly -and $who -eq $sid -and ([int64]$ace.AccessMask -band 2032127) -eq 2032127){$full=$true}
    }
    if($private -and !$full){throw 'acl_invalid'}
  }
  function checkAncestors([string]$p){$chain=@();while($p){$chain=@($p)+$chain;$next=[IO.Directory]::GetParent($p);if($null -eq $next){break};$p=$next.FullName};foreach($ancestor in $chain){checkPath $ancestor $true $false}}
  checkAncestors $local;checkAncestors $common
  # Scope only the fixed historical project root, state and named DB metadata; no content read.
  $history=[IO.Path]::Combine($userHome,'AI-Software-House','unified-v1-acceptance')
  $historyState=[IO.Path]::Combine($history,'state')
  checkAncestors $historyState
  checkPath ([IO.Path]::Combine($historyState,'release-control.sqlite')) $false $false
  $vendor=[IO.Path]::Combine($common,'OpenAI');$managed=[IO.Path]::Combine($vendor,'Codex')
  # GetAttributes differentiates absence from access-denied; never assume Directory.Exists false means clear.
  function missing([string]$p){try{[void][IO.File]::GetAttributes($p);return $false}catch [IO.FileNotFoundException]{return $true}catch [IO.DirectoryNotFoundException]{return $true}}
  if(!(missing $vendor)){checkPath $vendor $true $false;if(!(missing $managed)){checkPath $managed $true $false;throw 'managed_present'}}
  foreach($h in @([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryHive]::CurrentUser)){foreach($v in @([Microsoft.Win32.RegistryView]::Registry64,[Microsoft.Win32.RegistryView]::Registry32)){$b=[Microsoft.Win32.RegistryKey]::OpenBaseKey($h,$v);try{$k=$b.OpenSubKey('SOFTWARE\Policies\OpenAI\Codex',$false);if($null -ne $k){$k.Dispose();throw 'managed_present'}}finally{$b.Dispose()}}}
  $r.localPolicyPresenceClear=$true
  $root=[IO.Path]::Combine($local,'ASH-ACL-POC-'+$Attempt);$homePath=[IO.Path]::Combine($root,'home')
  $leasePath=[IO.Path]::Combine($local,'ASH-ACL-POC-lease')
  if($Stage -eq 'parents'){if(!(missing $root) -or !(missing $leasePath)){throw 'existing_attempt'}}else{
    checkPath $leasePath $true $true
    if([IO.Directory]::GetFileSystemEntries($leasePath).Length -ne 0){throw 'inventory'}
    if($Stage -eq 'lease'){if(!(missing $root)){throw 'existing_attempt'}}else{
    checkPath $root $true $true;checkPath $homePath $true $true
    $entries=[IO.Directory]::GetFileSystemEntries($root);if($entries.Length -ne 1 -or $entries[0] -ne $homePath){throw 'inventory'}
    $entries=[IO.Directory]::GetFileSystemEntries($homePath)
    if($Stage -eq 'empty'){if($entries.Length -ne 0){throw 'inventory'}}else{$cfg=[IO.Path]::Combine($homePath,'config.toml');if($entries.Length -ne 1 -or $entries[0] -ne $cfg){throw 'inventory'};checkPath $cfg $false $true}
    }
    $r.aclVerified=$true
  }
  $r.status='PASS';$r.code='none'
}catch{if($_.Exception.Message -cin @('module_path','host_policy','known_folders','path_type','acl_invalid','acl_unsupported','unsafe_ancestor','managed_present','existing_attempt','inventory')){$r.code=$_.Exception.Message}else{$r.code='local_check_failed'}}
# Fixed schema only; module-qualified serialization. If unavailable, exit without a positive result.
$r | Microsoft.PowerShell.Utility\ConvertTo-Json -Compress
