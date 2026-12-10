# Fixed local profile provisioning and ACL/managed-layer inspection. No Codex, auth file contents or network.
param([Parameter(Mandatory=$true)][ValidateSet('prepare','inspect')][string]$Action,
      [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')][string]$ProfileId)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$r = [ordered]@{schema=1; stage=$Action; aclVerified=$false; managedLocalClear=$false; reason='local_security_unverified'}
function itemOrMissing([string]$p) { try { return Get-Item -LiteralPath $p -Force -ErrorAction Stop } catch [System.Management.Automation.ItemNotFoundException] { return $null } }
try {
 $identity=[System.Security.Principal.WindowsIdentity]::GetCurrent()
 $sid=$identity.User.Value
 $trusted=@($sid,'S-1-5-18','S-1-5-32-544')
 $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
 $common=[Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)
 if (-not $local -or -not $common -or $local -ne $env:LOCALAPPDATA -or $common -ne $env:ProgramData) { throw 'folder_mismatch' }
 function plain([string]$p,[bool]$directory) {
   $i=Get-Item -LiteralPath $p -Force
   if (($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -or ($i.PSIsContainer -ne $directory)) { throw 'reparse_or_type' }
   return $i
 }
 function aclCheck([string]$p,[bool]$private,[bool]$protected) {
   $a=Get-Acl -LiteralPath $p
   $raw=[System.Security.AccessControl.RawSecurityDescriptor]::new($a.GetSecurityDescriptorBinaryForm(),0)
   if ($null -eq $raw.DiscretionaryAcl) { throw 'null_dacl' }
   if ($a.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -notin $trusted) { throw 'owner_untrusted' }
   if ($protected -and -not $a.AreAccessRulesProtected) { throw 'inheritance_unprotected' }
   $hasUser=$false
   # Nontrusted parents may have read/traverse rights, but not mutation/delete rights.
   $danger=([int64][System.Security.AccessControl.FileSystemRights]::Write -bor [int64][System.Security.AccessControl.FileSystemRights]::Delete -bor [int64][System.Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [int64][System.Security.AccessControl.FileSystemRights]::ChangePermissions -bor [int64][System.Security.AccessControl.FileSystemRights]::TakeOwnership)
   foreach($rule in $a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])) {
     $who=$rule.IdentityReference.Value
     if ($rule.AccessControlType -eq 'Allow') {
       if ($who -notin $trusted -and ($private -or (([int64]$rule.FileSystemRights -band $danger) -ne 0))) { throw 'untrusted_acl' }
       if ($who -eq $sid -and (([int64]$rule.FileSystemRights -band [int64][System.Security.AccessControl.FileSystemRights]::FullControl) -eq [int64][System.Security.AccessControl.FileSystemRights]::FullControl)) { $hasUser=$true }
     } elseif ($private) { throw 'private_deny_ace' }
   }
   if ($private -and -not $hasUser) { throw 'owner_access_missing' }
 }
 function createPrivate([string]$p) {
   if ($null -ne (itemOrMissing $p)) { throw 'existing_profile' }
   $a=New-Object System.Security.AccessControl.DirectorySecurity
   $a.SetAccessRuleProtection($true,$false)
   $a.SetOwner($identity.User)
   foreach ($s in $trusted | Select-Object -Unique) {
     $rule=[System.Security.AccessControl.FileSystemAccessRule]::new([System.Security.Principal.SecurityIdentifier]::new($s),[System.Security.AccessControl.FileSystemRights]::FullControl,([System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit),[System.Security.AccessControl.PropagationFlags]::None,[System.Security.AccessControl.AccessControlType]::Allow)
     $a.AddAccessRule($rule)
   }
   [void][IO.Directory]::CreateDirectory($p,$a)
   [void](plain $p $true); aclCheck $p $true $true
 }
 # Conservative presence-only local managed-policy check. Never disable or read policy contents.
 [void](plain $common $true)
 $vendor=Join-Path $common 'OpenAI'
 if ($null -ne (itemOrMissing $vendor)) { [void](plain $vendor $true) }
 $managed=Join-Path $vendor 'Codex'
 $mi=itemOrMissing $managed
 if ($null -ne $mi) { [void](plain $managed $true); if (@(Get-ChildItem -LiteralPath $managed -Force).Count -gt 0) { $r.reason='managed_layer_present'; throw 'managed' } }
 foreach ($h in @([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryHive]::CurrentUser)) {
   foreach ($v in @([Microsoft.Win32.RegistryView]::Registry64,[Microsoft.Win32.RegistryView]::Registry32)) {
     $b=[Microsoft.Win32.RegistryKey]::OpenBaseKey($h,$v)
     try { $k=$b.OpenSubKey('SOFTWARE\Policies\OpenAI\Codex',$false); if ($null -ne $k) { $k.Dispose(); $r.reason='managed_policy_present'; throw 'managed' } } finally { $b.Dispose() }
   }
 }
 $r.managedLocalClear=$true
 # Existing parent ACLs are inspected, not changed. Create only a new project profile tree.
 $userHome=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
 if (-not $userHome -or -not $local.StartsWith($userHome.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'local_folder_outside_user' }
 $ancestor=$local
 while ($true) {
   [void](plain $ancestor $true); aclCheck $ancestor $false $false
   if ($ancestor -eq $userHome) { break }
   $ancestor=[IO.Path]::GetDirectoryName($ancestor)
   if (-not $ancestor) { throw 'ancestor_missing' }
 }
 $project=Join-Path $local 'AI-Software-House'; $base=Join-Path $project 'codex-profiles'
 if ($Action -eq 'prepare' -and $null -eq (itemOrMissing $project)) { createPrivate $project }
 [void](plain $project $true); aclCheck $project $false $false
 if ($Action -eq 'prepare' -and $null -eq (itemOrMissing $base)) { createPrivate $base }
 [void](plain $base $true); aclCheck $base $true $true
 $root=Join-Path $base $ProfileId; $home=Join-Path $root 'home'
 if ($Action -eq 'prepare') { createPrivate $root; createPrivate $home }
 [void](plain $root $true); aclCheck $root $true $true
 [void](plain $home $true); aclCheck $home $true $true
 # Bounded traversal without following reparse points. Metadata only, never auth.json contents.
 $queue=New-Object 'System.Collections.Generic.Queue[string]'; $queue.Enqueue($root); $count=0
 while ($queue.Count -gt 0) { $d=$queue.Dequeue(); foreach ($i in Get-ChildItem -LiteralPath $d -Force) { $count++; if ($count -gt 2000) { throw 'inventory_limit' }; if ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'reparse_or_type' }; aclCheck $i.FullName $true $false; if ($i.PSIsContainer) { $queue.Enqueue($i.FullName) } } }
 $r.aclVerified=$true; $r.reason='ok'
} catch { if ($r.reason -eq 'local_security_unverified') { $r.reason='acl_or_policy_check_failed' } }
$r | ConvertTo-Json -Compress
