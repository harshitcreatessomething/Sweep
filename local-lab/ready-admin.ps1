# The only part that needs an administrator. ready.ps1 -Run starts it and Windows asks first.
# It lets the hotspot, and nothing else, reach Node.js on this PC, and takes that back at the end.
#
# In this order: write down what there was, register a recovery that Windows runs by itself, then change.
# The end comes with the stop flag of this run, with the end of the window that started it, or after 25 minutes.
# If this helper is killed or the power fails, the recovery runs at the next start or sign-in, or 5 minutes
# after the time limit, whichever comes first. The firewall rules also vanish with every restart.
#
# Exit codes: 0 everything of Sweep is gone. 2 another run is active, nothing was changed.
#             3 recovery pending. 4 it could not start, and nothing of it is left.
param(
  [int]$ParentId, [long]$ParentStart,  # who started this: process ID and start time (UTC ticks)
  [string]$Run,                        # ID of this run, 32 hex digits
  [string]$Node,
  [switch]$Hosts, [switch]$HotspotWasOn,
  [switch]$Restore,
  [ValidateRange(5, 1500)][int]$Seconds = 1500,
  [string]$PauseAfter                  # for recovery-windows.ps1: stand still after this step
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$source = $MyInvocation.MyCommand.ScriptContents
$began = [DateTime]::UtcNow; $clock = [Diagnostics.Stopwatch]::StartNew()
$group = 'SweepLocalTest'; $mark = '# Sweep Local test'; $address = '192.168.137.1'; $near = '192.168.137.0/24'
$file = Join-Path ([Environment]::SystemDirectory) 'drivers\etc\hosts'
$base = Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'Sweep'
$status = Join-Path $base 'status.json'
$again = 'powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Restore'
$bytes = [Text.Encoding]::GetEncoding(28591)  # one byte is one character, whatever is in the file
$trusted = 'S-1-5-32-544', 'S-1-5-18'         # Administrators, SYSTEM
$idShape = '^[0-9a-f]{32}$'

function Get-Hash([byte[]]$Data) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try { [BitConverter]::ToString($sha.ComputeHash($Data)).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
}
function Write-Through([string]$Path, [byte[]]$Data) {
  $s = New-Object IO.FileStream($Path, [IO.FileMode]::Create, [IO.FileAccess]::Write, [IO.FileShare]::None)
  try { $s.Write($Data, 0, $Data.Length); $s.Flush($true) } finally { $s.Dispose() }
}

# --- The folder for records. Only administrators and Windows itself can read or change it. ---
function Test-Base {
  $item = Get-Item -LiteralPath $base -Force
  if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
  $acl = [IO.Directory]::GetAccessControl($base)
  if ("$($acl.GetOwner([Security.Principal.SecurityIdentifier]))" -notin $trusted -or -not $acl.AreAccessRulesProtected) { return $false }
  foreach ($r in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) { if ("$($r.IdentityReference)" -notin $trusted) { return $false } }
  return $true
}
function Open-Base {
  if (-not (Test-Path -LiteralPath $base)) {
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetSecurityDescriptorSddlForm('O:BAG:BAD:P(A;OICI;FA;;;BA)(A;OICI;FA;;;SY)')
    $null = [IO.Directory]::CreateDirectory($base, $acl)
  }
  if (-not (Test-Base)) { throw "The folder $base was not made by Sweep. Rename it, then try again." }
}
# One small file that the window without administrator rights may read: state and what to do, nothing private.
function Write-Status([string]$State, [string[]]$Text) {
  Open-Base
  Write-Through $status ([Text.Encoding]::UTF8.GetBytes((@{ run = $Run; state = $State; text = @($Text) } | ConvertTo-Json -Compress)))
  $acl = New-Object Security.AccessControl.FileSecurity
  $acl.SetSecurityDescriptorSddlForm('O:BAG:BAD:P(A;;FA;;;BA)(A;;FA;;;SY)(A;;FR;;;BU)')
  [IO.File]::SetAccessControl($status, $acl)
}

# --- The hosts file ---
function Read-Hosts { if (Test-Path -LiteralPath $file) { return , [IO.File]::ReadAllBytes($file) }; return $null }
# Swaps the whole file in one step. A reader sees the old file or the new one, never a part.
# Other programs cannot write to it between the comparison and the swap. False: someone else changed it first.
function Set-Hosts([string]$Id, [byte[]]$Expected, [byte[]]$New, [string]$Access) {
  $temporary = "$file.sweep-$Id.tmp"
  $lock = $null
  try {
    for ($i = 0; -not $lock; $i++) {
      try { $lock = [IO.File]::Open($file, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::Read -bor [IO.FileShare]::Delete)) }
      catch { if ($i -ge 20) { throw }; Start-Sleep -Milliseconds 250 }
    }
    $memory = New-Object IO.MemoryStream
    $lock.CopyTo($memory)
    if ((Get-Hash $memory.ToArray()) -ne (Get-Hash $Expected)) { return $false }
    Write-Through $temporary $New
    Set-Access $temporary $Access
    [IO.File]::Replace($temporary, $file, [NullString]::Value)
  } finally {
    if ($lock) { $lock.Dispose() }
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
  }
  Set-Access $file $Access
  Clear-DnsClientCache -ErrorAction SilentlyContinue
  return $true
}
function Get-Access([string]$Path) { [IO.File]::GetAccessControl($Path).GetSecurityDescriptorSddlForm('Owner, Group, Access') }
# The swap takes the owner from the new file, and hosts belongs to Windows itself. An administrator may only
# hand a file over with the restore privilege. .NET has it, but not in the open, hence the detour.
function Set-Access([string]$Path, [string]$Access) {
  if ((Get-Access $Path) -eq $Access) { return }
  $acl = New-Object Security.AccessControl.FileSecurity
  $acl.SetSecurityDescriptorSddlForm($Access, 'Owner, Group, Access')
  $kind = [IO.File].Assembly.GetType('System.Security.AccessControl.Privilege')
  $right = [Activator]::CreateInstance($kind, [object[]]@('SeRestorePrivilege'))
  $null = $kind.GetMethod('Enable').Invoke($right, $null)
  try { [IO.File]::SetAccessControl($Path, $acl) } finally { $null = $kind.GetMethod('Revert').Invoke($right, $null) }
}
function Get-Count([string]$Text, [string]$Part) { [regex]::Matches($Text, [regex]::Escape($Part)).Count }
# The file without the block of this run, or nothing when the block is not exactly as Sweep wrote it.
function Remove-Block([string]$Text, $Record) {
  $open = "$mark $($Record.run), start"; $end = "$mark $($Record.run), end"
  if ((Get-Count $Text $open) -ne 1 -or (Get-Count $Text $end) -ne 1) { return $null }
  $from = $Text.IndexOf($open, [StringComparison]::Ordinal); $to = $Text.IndexOf($end, [StringComparison]::Ordinal)
  if ($to -lt $from -or ($from -gt 0 -and $Text[$from - 1] -ne "`n")) { return $null }
  $inside = $Text.Substring($from + $open.Length, $to - $from - $open.Length) -split "`r?`n"
  if ($inside.Count -lt 2 -or $inside[0] -ne '' -or $inside[-1] -ne '') { return $null }
  $ours = @($Record.names | ForEach-Object { "$address $_" })
  for ($i = 1; $i -lt $inside.Count - 1; $i++) { if ($ours -cnotcontains $inside[$i]) { return $null } }
  $before = $Text.Substring(0, $from); $after = $Text.Substring($to + $end.Length)
  if ($after -ne '') {
    if ($after -notmatch '\A\r?\n') { return $null }
    $after = $after.Substring($Matches[0].Length)
  }
  # Sweep ended the last line of the file if it had no end. Take that back, unless more lines follow now.
  if ($Record.lineEnd -and $after -eq '') { $before = $before -replace '\r?\n\z', '' }
  return $before + $after
}
function Undo-Hosts($Record, [string]$Backup) {
  $hint = "The copy from before the test is $Backup. Open Notepad as administrator, open $file, compare the two, take out the lines of Sweep and save. Then run: $again"
  $saved = if (Test-Path -LiteralPath $Backup) { [IO.File]::ReadAllBytes($Backup) } else { $null }
  if ($null -ne $saved -and (Get-Hash $saved) -ne $Record.original) { $saved = $null }
  $temporary = "$file.sweep-$($Record.run).tmp"
  if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
  for ($try = 0; $try -lt 5; $try++) {
    $now = Read-Hosts
    if ($null -eq $now) {
      if ($null -eq $saved) { return "The hosts file is missing. $hint" }
      Write-Through $temporary $saved; Set-Access $temporary $Record.access; [IO.File]::Move($temporary, $file)
      continue
    }
    $text = $bytes.GetString($now)
    if ((Get-Count $text "$mark $($Record.run),") -eq 0) { Set-Access $file $Record.access; return $null }
    $clean = Remove-Block $text $Record
    if ($null -eq $clean) { return "The hosts file was left alone, because the lines of Sweep in it are not as the test wrote them. $hint" }
    $new = $bytes.GetBytes([string]$clean)
    if ((Get-Hash $now) -eq $Record.applied -and (Get-Hash $new) -ne $Record.original) { return "The hosts file was left alone, because the result would not be the file from before. $hint" }
    $null = Set-Hosts $Record.run $now $new $Record.access
  }
  return "Another program keeps changing the hosts file. $hint"
}

# --- The firewall. The active store is the one that Windows empties at every restart. ---
function Get-SweepRules {
  $all = @(Get-NetFirewallRule -PolicyStore ActiveStore -ErrorAction Stop)
  if (-not $all.Count) { throw 'Windows did not list its firewall rules.' }
  $all | Where-Object { "$($_.Group)" -like "$group*" }
}

# --- The record of a run, and the recovery that Windows starts ---
function Get-TaskName([string]$Id) { "Sweep recovery $Id" }
function Read-Record([string]$Folder, [string]$Id) {
  try {
    $r = [IO.File]::ReadAllText((Join-Path $Folder 'record.json')) | ConvertFrom-Json
    $good = $r.version -eq 1 -and $r.run -ceq $Id -and $r.original -match '^[0-9a-f]{64}$' -and $r.applied -match '^[0-9a-f]{64}$' -and
      $r.hosts -is [bool] -and $r.lineEnd -is [bool] -and @($r.rules).Count -eq 2 -and $r.access -and
      -not @($r.rules | Where-Object { $_ -notlike "$group-$Id-*" }).Count -and (-not $r.hosts -or @($r.names).Count)
    if ($good) { return $r }
  } catch { }
  return $null
}
function New-Recovery([string]$Folder) {
  $copy = Join-Path $Folder 'helper.ps1'
  $shell = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\v1.0\powershell.exe'
  $action = New-ScheduledTaskAction -Execute $shell -Argument "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File `"$copy`" -Restore"
  $when = @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -AtLogOn), (New-ScheduledTaskTrigger -Once -At (Get-Date).AddSeconds($Seconds + 300)))
  $how = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  $who = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  $null = Register-ScheduledTask -TaskName (Get-TaskName $Run) -Action $action -Trigger $when -Settings $how -Principal $who -Description 'Puts back what an interrupted Sweep Local test changed, then removes itself.'
}
function Remove-Run([string]$Folder, [string]$Id) {
  # The task first. A folder without a task does nothing, and the next start of this helper removes it.
  if (Get-ScheduledTask | Where-Object { $_.TaskName -eq (Get-TaskName $Id) }) { Unregister-ScheduledTask -TaskName (Get-TaskName $Id) -Confirm:$false }
  Remove-Item -LiteralPath $Folder -Recurse -Force
}

# Takes back one run and answers with what is still open. Safe to repeat.
function Undo-Run([string]$Folder) {
  $id = (Split-Path $Folder -Leaf).Substring(4)
  $backup = Join-Path $Folder 'hosts.original'
  $record = Read-Record $Folder $id
  if (-not $record) {
    $now = Read-Hosts
    $left = $null -eq $now -or (Get-Count $bytes.GetString($now) "$mark $id,") -or @(Get-SweepRules | Where-Object { $_.Group -eq "$group-$id" }).Count
    if ($left) { return "The record of the test in $Folder is damaged or missing, so nothing was changed. Restart Windows: its firewall rules go then. If the hosts file has lines of Sweep, open Notepad as administrator, open $file, take them out and save. The copy from before the test is $backup. Then run: $again" }
    Remove-Run $Folder $id  # it never came to a change, or somebody has put it right by hand
    return
  }
  $open = @()
  foreach ($r in @(Get-SweepRules | Where-Object { $_.Group -eq "$group-$id" })) {
    if ($record.rules -ccontains $r.Name) { Remove-NetFirewallRule -PolicyStore ActiveStore -Name $r.Name -ErrorAction SilentlyContinue }
  }
  if (@(Get-SweepRules | Where-Object { $_.Group -eq "$group-$id" }).Count) { $open += "A firewall rule of Sweep is still there. Restart Windows (Restart, not Shut down), then run: $again" }
  if ($record.hosts) { $problem = Undo-Hosts $record $backup; if ($problem) { $open += $problem } }
  if ($open.Count) { return $open }
  Remove-Run $Folder $id
}
function Undo-All {
  $open = @(); $known = @()
  if (Test-Path -LiteralPath $base) {
    if (-not (Test-Base)) { return "The folder $base was not made by Sweep. Nothing was changed. Rename it, then run: $again" }
    foreach ($f in @(Get-ChildItem -LiteralPath $base -Directory -Force | Where-Object { $_.Name -match '^run-[0-9a-f]{32}$' })) {
      $problems = @(Undo-Run $f.FullName)
      if ($problems.Count) { $open += $problems; $known += $f.Name.Substring(4) }
    }
  }
  # Whatever looks like Sweep but is in no record is not touched, only reported.
  if (@(Get-SweepRules | Where-Object { $_.Group -notin @($known | ForEach-Object { "$group-$_" }) }).Count) {
    $open += "There is a firewall rule named SweepLocalTest that no record of Sweep explains. It was left alone. Restart Windows (Restart, not Shut down). If it is still there, remove it in Windows Defender Firewall > Advanced settings > Inbound rules. Then run: $again"
  }
  $now = Read-Hosts
  if ($null -ne $now) {
    $text = $bytes.GetString($now)
    foreach ($id in $known) { $text = $text.Replace("$mark $id,", '') }
    if (Get-Count $text $mark) { $open += "The hosts file has lines of Sweep that no record explains. They were left alone. Open Notepad as administrator, open $file, take out the lines from '$mark ... start' to '$mark ... end' and save. Then run: $again" }
  }
  return $open
}
function Invoke-Undo {
  for ($try = 1; ; $try++) {
    try { return @(Undo-All) }
    catch { if ($try -ge 5) { return "Windows did not allow the cleanup ($($_.Exception.Message)). Restart Windows (Restart, not Shut down), then run: $again" }; Start-Sleep -Seconds 3 }
  }
}
# Tell the result, and leave no folder behind when nothing is open.
function Complete-Undo([string[]]$Open) {
  if ($Open.Count) {
    Write-Host 'Recovery pending.'; $Open | ForEach-Object { Write-Host "  - $_" }
    try { Write-Status 'pending' $Open } catch { }
    return
  }
  if ((Test-Path -LiteralPath $base) -and (Test-Base)) {
    if (Test-Path -LiteralPath $status) { Remove-Item -LiteralPath $status -Force }
    if (-not @(Get-ChildItem -LiteralPath $base -Force).Count) { Remove-Item -LiteralPath $base -Force }
  }
}
function Step([string]$Name) {
  Write-Status $(if ($PauseAfter -eq $Name) { "paused $Name" } else { "after $Name" }) @()
  while ($PauseAfter -eq $Name) { Start-Sleep -Seconds 1 }
}

function Start-Run {
  if ($Run -cnotmatch $idShape) { throw 'No run ID' }
  if (-not (Test-Path -LiteralPath $Node -PathType Leaf)) { throw 'No Node.js' }
  # A process ID can be used again. The start time tells the two apart, and the open handle keeps the ID ours.
  $parent = Get-Process -Id $ParentId -ErrorAction SilentlyContinue
  if (-not $parent -or $parent.StartTime.ToUniversalTime().Ticks -ne $ParentStart) { throw 'The window that started this is gone.' }
  $null = $parent.Handle
  $original = Read-Hosts
  if ($null -eq $original) { throw 'This PC has no hosts file.' }
  $old = $bytes.GetString($original); $new = $old; $names = @(); $lineEnd = $false
  if ($Hosts) {
    if ($old.Contains("`0")) { throw 'The hosts file is not plain text.' }
    if ((Get-Item -LiteralPath $file -Force).Attributes -band ([IO.FileAttributes]::ReparsePoint -bor [IO.FileAttributes]::ReadOnly)) { throw 'The hosts file is a link or read-only.' }
    $names = @(& $Node (Join-Path (Split-Path $PSScriptRoot) 'local-server.cjs') '--names' | Where-Object { $_ -match '^[a-z0-9.-]+\.ecouser\.net$' })
    if (-not $names.Count) { throw 'No names' }
    $lineEnd = $old -ne '' -and -not $old.EndsWith("`n")
    $new = $old + $(if ($lineEnd) { "`r`n" }) + "$mark $Run, start`r`n" + (($names | ForEach-Object { "$address $_" }) -join "`r`n") + "`r`n$mark $Run, end`r`n"
  }
  $changed = $bytes.GetBytes($new); $access = Get-Access $file
  $rules = "$group-$Run-tcp", "$group-$Run-udp"

  # 1. Write down what there is.
  Open-Base
  $folder = Join-Path $base "run-$Run"
  if (Test-Path -LiteralPath $folder) { throw 'This run ID was used before.' }
  $null = [IO.Directory]::CreateDirectory($folder)
  Write-Through (Join-Path $folder 'hosts.original') $original
  Write-Through (Join-Path $folder 'helper.ps1') ([Text.Encoding]::ASCII.GetBytes($source))
  $record = [ordered]@{ version = 1; run = $Run; started = $began.ToString('o'); original = Get-Hash $original; applied = Get-Hash $changed; access = $access
    hosts = [bool]$Hosts; lineEnd = $lineEnd; names = $names; rules = $rules; hotspotWasOn = [bool]$HotspotWasOn }
  Write-Through (Join-Path $folder 'record.json') ([Text.Encoding]::UTF8.GetBytes(($record | ConvertTo-Json)))
  if (-not (Read-Record $folder $Run)) { throw 'The record could not be read back.' }
  Step 'record'
  # 2. Let Windows put it back if this helper cannot.
  New-Recovery $folder
  Step 'recovery'
  # 3. Change.
  if ($Hosts) {
    if (-not (Set-Hosts $Run $original $changed $access)) { throw 'The hosts file changed at the same moment.' }
    Step 'hosts'
  }
  $rule = @{ PolicyStore = 'ActiveStore'; Group = "$group-$Run"; Direction = 'Inbound'; Action = 'Allow'; Program = $Node; LocalAddress = $address; RemoteAddress = $near }
  $null = New-NetFirewallRule @rule -Name $rules[0] -DisplayName 'Sweep Local test, TCP' -Protocol TCP -LocalPort 443, 8883
  Step 'rule1'
  $null = New-NetFirewallRule @rule -Name $rules[1] -DisplayName 'Sweep Local test, UDP' -Protocol UDP -LocalPort 53, 123
  Step 'rule2'
  Write-Status 'ready' @()
  $flag = Join-Path $PSScriptRoot "ready-stop-$Run.tmp"
  while (-not $parent.HasExited -and -not (Test-Path -LiteralPath $flag) -and $clock.Elapsed.TotalSeconds -lt $Seconds -and [DateTime]::UtcNow -lt $began.AddSeconds($Seconds)) { Start-Sleep -Milliseconds 500 }
}

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Write-Host 'This needs an administrator. Nothing was changed.'; exit 4 }
# One at a time, on the whole PC. Windows frees the name when its owner dies.
$one = $null; $mine = $false
try {
  $one = New-Object Threading.Mutex($false, 'Global\SweepLocalTest')
  $mine = $one.WaitOne($(if ($Restore) { 20000 } else { 0 }))
} catch [Threading.AbandonedMutexException] { $mine = $true } catch { }
if (-not $mine) { Write-Host 'Another Sweep test is running. Nothing was changed.'; exit 2 }

$code = 0
$open = @(Invoke-Undo)
if ($open.Count) { $code = 3 }
elseif (-not $Restore) {
  try { Start-Run } catch { Write-Host "The test could not start: $($_.Exception.Message)"; $code = 4 }
  finally { $open = @(Invoke-Undo); if ($open.Count) { $code = 3 }; Complete-Undo $open }
}
if ($Restore -or $code -eq 3) { Complete-Undo $open }
$one.ReleaseMutex()
exit $code
