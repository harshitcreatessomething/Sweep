# Proves the cleanup of ready-admin.ps1 with the real firewall, the real hosts file and the real Task Scheduler.
# Only for a disposable Windows machine of GitHub. It refuses to run anywhere else. No robot, no hotspot.
# The process that "started" the helper is made up, and so are the server names.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:OS -ne 'Windows_NT') { Write-Output 'Only for a disposable machine of GitHub. Nothing was done.'; exit 1 }

$hostsFile = Join-Path ([Environment]::SystemDirectory) 'drivers\etc\hosts'
$base = Join-Path $env:ProgramData 'Sweep'
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$lab = Join-Path $env:RUNNER_TEMP 'sweep lab\local-lab'   # with a space, as in many real paths
$null = New-Item -ItemType Directory -Force $lab
Copy-Item (Join-Path $PSScriptRoot 'ready-admin.ps1'), (Join-Path $PSScriptRoot 'ready.ps1') $lab
[IO.File]::WriteAllText((Join-Path (Split-Path $lab) 'local-server.cjs'), "console.log('fake-one.ecouser.net\nfake-two.ecouser.net\nnot a name')")
$helper = Join-Path $lab 'ready-admin.ps1'
$latin = [Text.Encoding]::GetEncoding(28591)
$first = [IO.File]::ReadAllBytes($hostsFile)
$script:failed = 0; $script:count = 0; $script:started = @()

function Check([string]$Name, [bool]$Good, $More) {
  if ($Good) { $script:count++; Write-Output "  ok   $Name" } else { $script:failed++; Write-Output "  FAIL $Name"; if ($More) { Write-Output ($More | Out-String) } }
}
function Get-Text { $latin.GetString([IO.File]::ReadAllBytes($hostsFile)) }
function Set-Text([string]$Text) { [IO.File]::WriteAllBytes($hostsFile, $latin.GetBytes($Text)) }
# Everything that must be the same afterwards, one line each.
function Get-Machine {
  "hosts $([Convert]::ToBase64String([IO.File]::ReadAllBytes($hostsFile)))"
  "access $((Get-Acl $hostsFile).Sddl)"
  "etc $((Get-ChildItem -Force (Split-Path $hostsFile)).Name -join ' ')"
  foreach ($store in 'ActiveStore', 'PersistentStore') {
    $program = @{}; $port = @{}; $place = @{}
    Get-NetFirewallApplicationFilter -PolicyStore $store -All | ForEach-Object { $program[$_.InstanceID] = $_.Program }
    Get-NetFirewallPortFilter -PolicyStore $store -All | ForEach-Object { $port[$_.InstanceID] = "$($_.Protocol) $($_.LocalPort) $($_.RemotePort)" }
    Get-NetFirewallAddressFilter -PolicyStore $store -All | ForEach-Object { $place[$_.InstanceID] = "$($_.LocalAddress) $($_.RemoteAddress)" }
    Get-NetFirewallRule -PolicyStore $store -All | ForEach-Object { "$store $($_.InstanceID) | $($_.DisplayName) | $($_.Group) | $($_.Enabled) $($_.Direction) $($_.Action) $($_.Profile) | $($program[$_.InstanceID]) | $($port[$_.InstanceID]) | $($place[$_.InstanceID])" } | Sort-Object
  }
  Get-ScheduledTask | Where-Object { $_.TaskName -like 'Sweep*' } | ForEach-Object { "task $($_.TaskName)" }
  "folder $(Test-Path $base)"
  "flags $(@(Get-ChildItem $lab -Filter '*.tmp').Name -join ' ')"
}
function Compare-Machine($Before) { @(Compare-Object $Before @(Get-Machine) | ForEach-Object { "$($_.SideIndicator) $($_.InputObject)" }) }
function Check-Same([string]$Name, $Before) { $d = @(Compare-Machine $Before); Check "$Name, and hosts and all firewall rules are as before" ($d.Count -eq 0) $d }
function New-Parent { $p = Start-Process powershell.exe -ArgumentList '-NoProfile', '-Command', 'Start-Sleep 900' -WindowStyle Hidden -PassThru; $null = $p.Handle; $script:started += $p; $p }
function Start-Script([string[]]$More) {
  $log = Join-Path $env:RUNNER_TEMP "helper-$([Guid]::NewGuid().ToString('N')).txt"
  $p = Start-Process powershell.exe -ArgumentList (@('-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', "`"$helper`"") + $More) -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
  $null = $p.Handle; $script:started += $p
  $p | Add-Member -NotePropertyName Log -NotePropertyValue $log -PassThru
}
function Start-Helper([string]$Id, $Parent, [string[]]$More) {
  Start-Script (@('-Run', $Id, '-ParentId', "$($Parent.Id)", '-ParentStart', "$($Parent.StartTime.ToUniversalTime().Ticks)", '-Node', "`"$node`"") + $More)
}
function Get-Exit($Process, [int]$Seconds = 90) { if ($Process.WaitForExit($Seconds * 1000)) { $Process.ExitCode } else { 'still running' } }
function Get-Log($Process) { Get-Content $Process.Log, "$($Process.Log).err" -ErrorAction SilentlyContinue }
function Get-Status { try { [IO.File]::ReadAllText((Join-Path $base 'status.json')) | ConvertFrom-Json } catch { } }
function Wait-State([string]$Id, [string]$State, $Process) {
  for ($i = 0; $i -lt 300; $i++) { $s = Get-Status; if ($s.run -eq $Id -and $s.state -eq $State) { return $true }; if ($Process.HasExited) { return $false }; Start-Sleep -Milliseconds 200 }
  return $false
}
function Get-Ours([string]$Id) { @(Get-NetFirewallRule -PolicyStore ActiveStore | Where-Object { $_.Group -eq "SweepLocalTest-$Id" }) }
function Get-Task([string]$Id) { Get-ScheduledTask | Where-Object { $_.TaskName -eq "Sweep recovery $Id" } }
# Starts the task that the helper registered, as Windows does at a start, and waits for it to remove itself.
function Start-Recovery([string]$Id) {
  Start-ScheduledTask -TaskName "Sweep recovery $Id"
  for ($i = 0; $i -lt 120; $i++) { if (-not (Get-Task $Id) -and -not (Test-Path $base)) { return $true }; Start-Sleep -Milliseconds 500 }
  return $false
}
function New-Id { [Guid]::NewGuid().ToString('N') }
function Restore-Exit { $p = Start-Script @('-Restore'); $e = Get-Exit $p; $script:said = Get-Log $p; $e }
# Runs up to a step, stops there and kills the helper without any chance to clean up.
function Stop-At([string]$Step, [string[]]$More = @('-Hosts')) {
  $script:id = New-Id; $p = New-Parent
  $h = Start-Helper $script:id $p ($More + @('-PauseAfter', $Step))
  $there = Wait-State $script:id "paused $Step" $h
  Stop-Process -Id $h.Id -Force; $h.WaitForExit()
  Stop-Process -Id $p.Id -Force
  if (-not $there) { Check "reached step $Step" $false (Get-Log $h) }
}
function Case([string]$Name) { Write-Output ''; Write-Output "$Name" }

try {
  # A file that is hard to keep: a byte outside ASCII and no end of the last line. Other cases use the file of the machine.
  $hard = "# caf$([char]0xE9)`r`n127.0.0.1 original.invalid`n127.0.0.1 last.invalid"
  $null = New-NetFirewallRule -Name 'other-test-rule' -DisplayName 'Another program' -Group 'Another program' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 443, 8883 -Program $node
  Start-Sleep -Seconds 2
  $before = @(Get-Machine)
  Write-Output "$($PSVersionTable.PSVersion), $(@($before | Where-Object { $_ -like '*Store *' }).Count) firewall rule entries, access of hosts: $((Get-Acl $hostsFile).Sddl)"

  foreach ($text in $latin.GetString($first), $hard) {
    Set-Text $text; $before = @(Get-Machine)
    Case "Clean end with the stop flag ($(if ($text -eq $hard) { 'a file without a last line end' } else { 'the file of this machine' }))"
    $id = New-Id; $parent = New-Parent
    $h = Start-Helper $id $parent @('-Hosts', '-HotspotWasOn')
    Check 'ready' (Wait-State $id 'ready' $h) (Get-Log $h)
    $rules = @(Get-Ours $id)
    $kept = @($rules | ForEach-Object { "$($_.PolicyStoreSourceType) $($_.Direction) $($_.Action) $(($_ | Get-NetFirewallAddressFilter).LocalAddress) $(($_ | Get-NetFirewallAddressFilter).RemoteAddress) $(($_ | Get-NetFirewallApplicationFilter).Program) $(($_ | Get-NetFirewallPortFilter).Protocol) $(($_ | Get-NetFirewallPortFilter).LocalPort -join ',')" } | Sort-Object)
    Check 'two rules with program, address and ports, none in the store that survives a restart' ($rules.Count -eq 2 -and $kept[0] -eq "Dynamic Inbound Allow 192.168.137.1 192.168.137.0/255.255.255.0 $node TCP 443,8883" -and $kept[1] -eq "Dynamic Inbound Allow 192.168.137.1 192.168.137.0/255.255.255.0 $node UDP 53,123" -and -not @(Get-NetFirewallRule -PolicyStore PersistentStore | Where-Object { $_.Group -like 'SweepLocalTest*' }).Count) $kept
    Check 'the hosts lines carry the run ID and Windows uses them' ((Get-Text).StartsWith($text) -and (Get-Text) -match "# Sweep Local test $id, start\r\n192\.168\.137\.1 fake-one\.ecouser\.net\r\n192\.168\.137\.1 fake-two\.ecouser\.net\r\n# Sweep Local test $id, end\r\n\z" -and (Resolve-DnsName fake-two.ecouser.net -Type A | Select-Object -First 1).IPAddress -eq '192.168.137.1') (Get-Text)
    Check 'the permissions of hosts did not change' ("access $((Get-Acl $hostsFile).Sddl)" -eq $before[1]) (Get-Acl $hostsFile).Sddl
    $run = Join-Path $base "run-$id"; $record = [IO.File]::ReadAllText("$run\record.json") | ConvertFrom-Json
    Check 'the record has the exact file from before, the rules and the hotspot' ($latin.GetString([IO.File]::ReadAllBytes("$run\hosts.original")) -ceq $text -and @($record.rules).Count -eq 2 -and $record.hotspotWasOn -eq $true)
    Check 'the folder is for administrators and Windows only' ((Get-Acl $base).Sddl -match '^O:BAG:BAD:P(AI)?\(A;OICI;FA;;;SY\)\(A;OICI;FA;;;BA\)$' -and -not @((Get-Acl "$run\helper.ps1").Access | Where-Object { "$($_.IdentityReference)" -notin 'BUILTIN\Administrators', 'NT AUTHORITY\SYSTEM' }).Count) @((Get-Acl $base).Sddl, (Get-Acl "$run\helper.ps1").Sddl)
    $task = Get-Task $id
    Check 'the recovery runs as Windows, from that folder, at start, sign-in and after the limit' ($task.Principal.UserId -in 'SYSTEM', 'S-1-5-18' -and $task.Actions[0].Arguments -match [regex]::Escape("-File `"$run\helper.ps1`" -Restore") -and @($task.Triggers).Count -eq 3 -and -not $task.Settings.DisallowStartIfOnBatteries) ($task | Format-List *)
    Set-Content (Join-Path $lab "ready-stop-$(New-Id).tmp") 'stop'; Start-Sleep -Seconds 3
    Check 'the flag of another run does nothing' (-not $h.HasExited)
    Set-Content (Join-Path $lab "ready-stop-$id.tmp") 'stop'
    Check 'exit code 0' ((Get-Exit $h) -eq 0) (Get-Log $h)
    Remove-Item (Join-Path $lab 'ready-stop-*.tmp')
    Check-Same 'after the stop flag' $before
    Check 'a restore with nothing to do' ((Restore-Exit) -eq 0) $script:said
    Check-Same 'after that restore' $before
  }

  Case 'Without -Hosts the file is never written'
  $stamp = (Get-Item $hostsFile).LastWriteTimeUtc
  $id = New-Id; $parent = New-Parent; $h = Start-Helper $id $parent @()
  Check 'ready, two rules, hosts untouched' ((Wait-State $id 'ready' $h) -and @(Get-Ours $id).Count -eq 2 -and (Get-Text) -ceq $hard)
  Case 'The process that started it is killed'
  Stop-Process -Id $parent.Id -Force
  Check 'the helper ends by itself with 0' ((Get-Exit $h) -eq 0) (Get-Log $h)
  Check 'the time of the hosts file did not change' ((Get-Item $hostsFile).LastWriteTimeUtc -eq $stamp)
  Check-Same 'after the parent died' $before
  $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts'); $null = Wait-State $id 'ready' $h
  Stop-Process -Id $parent.Id -Force
  Check 'the same with -Hosts' ((Get-Exit $h) -eq 0) (Get-Log $h)
  Check-Same 'after the parent died' $before
  $parent = New-Parent
  $h = Start-Script @('-Run', (New-Id), '-ParentId', "$($parent.Id)", '-ParentStart', "$($parent.StartTime.ToUniversalTime().Ticks - 10000000)", '-Node', "`"$node`"", '-Hosts')
  Check 'a process with the same ID but another start time is not the parent' ((Get-Exit $h) -eq 4) (Get-Log $h)
  Check-Same 'after that' $before

  Case 'The deadline, while the process that started it still runs'
  $id = New-Id; $h = Start-Helper $id $parent @('-Hosts', '-Seconds', '25')
  Check 'ready' (Wait-State $id 'ready' $h) (Get-Log $h)
  Check 'ends by itself with 0' ((Get-Exit $h 60) -eq 0 -and -not $parent.HasExited) (Get-Log $h)
  Check-Same 'after the deadline' $before

  foreach ($step in 'record', 'recovery', 'hosts', 'rule1', 'rule2') {
    Case "The helper is killed after this step: $step"
    Stop-At $step
    $want = @{ record = 0, 0; recovery = 0, 0; hosts = 0, 1; rule1 = 1, 1; rule2 = 2, 1 }[$step]
    $now = @(Get-Ours $id).Count, [int](Get-Text).Contains("# Sweep Local test $id, end")
    Check "left behind: $($now[0]) rules, $($now[1]) hosts block" ("$now" -eq "$want")
    if ($step -eq 'record') { Check 'no change was made and no recovery is registered yet; a restore clears the record' (-not (Get-Task $id) -and (Restore-Exit) -eq 0) $script:said }
    else { Check 'the registered recovery ran and removed itself' (Start-Recovery $id) @(Get-Status) }
    Check-Same 'after the recovery' $before
  }

  Case 'The helper is killed during its own cleanup, at different moments'
  $caught = 0
  foreach ($wait in 200, 600, 1000, 1500, 2000, 2500, 3000, 4000) {
    $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts'); $null = Wait-State $id 'ready' $h
    Set-Content (Join-Path $lab "ready-stop-$id.tmp") 'stop'; Start-Sleep -Milliseconds $wait
    $alive = -not $h.HasExited
    Stop-Process -Id $h.Id -Force -ErrorAction SilentlyContinue; $h.WaitForExit()
    Remove-Item (Join-Path $lab "ready-stop-$id.tmp")
    $left = "$(@(Get-Ours $id).Count) rules, $([int](Get-Text).Contains($id)) hosts block, $(@(Get-Task $id).Count) task, folder $(Test-Path $base)"
    if ($alive) { $caught++ }
    $code = Restore-Exit
    Check "killed after $wait ms ($(if ($alive) { "at work: $left" } else { 'it had already ended' })), then a restore ends with 0" ($code -eq 0) $script:said
    Check-Same 'after that' $before
  }
  Check 'at least two of these kills hit the cleanup' ($caught -ge 2)

  Case 'A new test after a killed one puts the old one back first'
  Stop-At 'rule2'; $old = $id
  $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts')
  Check 'the old rules, lines and task are gone, the new ones are there' ((Wait-State $id 'ready' $h) -and -not @(Get-Ours $old).Count -and -not (Get-Text).Contains($old) -and -not (Get-Task $old) -and @(Get-Ours $id).Count -eq 2) (Get-Log $h)
  Case 'Two starts'
  $middle = @(Get-Machine)
  $second = Start-Helper (New-Id) $parent @('-Hosts')
  Check 'the second one says so with exit code 2' ((Get-Exit $second) -eq 2 -and (Get-Log $second) -match 'Another Sweep test is running') (Get-Log $second)
  $d = @(Compare-Machine $middle); Check 'it changed nothing and the first one goes on' ($d.Count -eq 0 -and -not $h.HasExited) $d
  Check 'a restore does not disturb a running test either' ((Restore-Exit) -eq 2 -and -not $h.HasExited) $script:said
  Stop-Process -Id $parent.Id -Force; $null = Get-Exit $h
  Check-Same 'after both' $before
  $parent = New-Parent; $ids = (New-Id), (New-Id)
  $both = @($ids | ForEach-Object { Start-Helper $_ $parent @('-Hosts') })
  for ($i = 0; $i -lt 300 -and "$((Get-Status).state)" -ne 'ready'; $i++) { Start-Sleep -Milliseconds 200 }
  Start-Sleep -Seconds 3
  $ended = @($both | Where-Object { $_.HasExited })
  Check 'at the same moment: one runs, one ends with 2' ($ended.Count -eq 1 -and $ended[0].ExitCode -eq 2 -and @(Get-NetFirewallRule -PolicyStore ActiveStore | Where-Object { $_.Group -like 'SweepLocalTest*' }).Count -eq 2) @($both | ForEach-Object { Get-Log $_ })
  Stop-Process -Id $parent.Id -Force; $both | ForEach-Object { $null = Get-Exit $_ }
  Check-Same 'after both' $before

  Case 'Two restores at once and one more'
  Stop-At 'rule2'
  $both = @((Start-Script @('-Restore')), (Start-Script @('-Restore')))
  Check 'both end with 0' ((Get-Exit $both[0]) -eq 0 -and (Get-Exit $both[1]) -eq 0) @($both | ForEach-Object { Get-Log $_ })
  Check 'the third as well' ((Restore-Exit) -eq 0) $script:said
  Check-Same 'after three restores' $before

  Case 'Somebody else edits the hosts file during the test'
  foreach ($text in $latin.GetString($first), $hard) {
    Set-Text $text; $before = @(Get-Machine)
    foreach ($way in 'end', 'kill') {
      $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts'); $null = Wait-State $id 'ready' $h
      Set-Text ("10.0.0.1 above.invalid`r`n" + (Get-Text) + "10.0.0.2 below.invalid`r`n")
      if ($way -eq 'kill') { Stop-Process -Id $h.Id -Force; $h.WaitForExit(); Check 'recovery after a kill' (Start-Recovery $id) @(Get-Status) }
      else { Set-Content (Join-Path $lab "ready-stop-$id.tmp") 'stop'; Check 'clean end' ((Get-Exit $h) -eq 0) (Get-Log $h); Remove-Item (Join-Path $lab "ready-stop-$id.tmp") }
      $middle = if ($text -eq $hard) { "`r`n" } else { '' }  # the new line below needs its own line
      Check 'both edits survive, nothing else is left' ((Get-Text) -ceq "10.0.0.1 above.invalid`r`n$text$($middle)10.0.0.2 below.invalid`r`n") (Get-Text)
      Set-Text $text
      Check-Same 'after the edit is taken out by hand' $before
    }
  }

  Case 'A hosts block that is not as Sweep wrote it is left alone'
  foreach ($damage in @(
    @('without its end', { param($t) $t.Replace("# Sweep Local test $id, end`r`n", '') }),
    @('with a line of somebody else inside', { param($t) $t.Replace("192.168.137.1 fake-two", "10.0.0.9 theirs.invalid`r`n192.168.137.1 fake-two") }),
    @('with its start twice', { param($t) $t + "# Sweep Local test $id, start`r`n" }))) {
    Stop-At 'rule2'
    $broken = & $damage[1] (Get-Text); Set-Text $broken
    $backup = Join-Path $base "run-$id\hosts.original"
    $code = Restore-Exit; $s = Get-Status
    Check "$($damage[0]): exit code 3, the file is untouched, the message names the backup and the next step" ($code -eq 3 -and (Get-Text) -ceq $broken -and $s.state -eq 'pending' -and "$($s.text)".Contains($backup) -and "$($s.text)" -match 'Notepad' -and $script:said -contains 'Recovery pending.') @($code, $s, $script:said)
    Check 'the backup is the file from before, the recovery stays registered, the rules are gone' ($latin.GetString([IO.File]::ReadAllBytes($backup)) -ceq $hard -and (Get-Task $id) -and -not @(Get-Ours $id).Count)
    $h = Start-Helper (New-Id) (New-Parent) @('-Hosts')
    Check 'no new test starts meanwhile' ((Get-Exit $h) -eq 3 -and (Get-Text) -ceq $broken) (Get-Log $h)
    Set-Text $hard  # what the message asks for
    Check 'after the repair by hand the restore ends with 0' ((Restore-Exit) -eq 0) $script:said
    Check-Same 'after that' $before
  }

  Case 'A damaged or missing record'
  foreach ($damage in 'cut off', 'of another run', 'missing') {
    Stop-At 'rule2'
    $path = Join-Path $base "run-$id\record.json"; $good = [IO.File]::ReadAllText($path); $there = Get-Text
    if ($damage -eq 'missing') { Remove-Item $path } elseif ($damage -eq 'cut off') { [IO.File]::WriteAllText($path, $good.Substring(0, 80)) } else { [IO.File]::WriteAllText($path, $good.Replace($id, (New-Id))) }
    $code = Restore-Exit; $s = Get-Status
    Check "$($damage): exit code 3, nothing is changed, the message names the backup" ($code -eq 3 -and (Get-Text) -ceq $there -and @(Get-Ours $id).Count -eq 2 -and "$($s.text)".Contains((Join-Path $base "run-$id\hosts.original"))) @($code, $s, $script:said)
    if ($damage -eq 'cut off') {
      # What the message asks for: a restart takes the rules, the owner takes out the lines.
      Get-Ours $id | Remove-NetFirewallRule; Set-Text $hard
    } else { [IO.File]::WriteAllText($path, $good) }
    Check 'then the restore ends with 0' ((Restore-Exit) -eq 0) $script:said
    Check-Same 'after that' $before
  }
  Stop-At 'rule2'; $there = Get-Text
  Unregister-ScheduledTask -TaskName "Sweep recovery $id" -Confirm:$false; Remove-Item $base -Recurse -Force
  $code = Restore-Exit
  Check 'the whole folder missing: exit code 3, nothing is changed, both leftovers are named' ($code -eq 3 -and (Get-Text) -ceq $there -and @(Get-Ours $id).Count -eq 2 -and "$((Get-Status).text)" -match 'firewall rule named SweepLocalTest[\s\S]*hosts file has lines of Sweep') @($code, (Get-Status))
  Get-Ours $id | Remove-NetFirewallRule; Set-Text $hard
  Check 'then the restore ends with 0' ((Restore-Exit) -eq 0) $script:said
  Check-Same 'after that' $before
  Stop-At 'record'; [IO.File]::WriteAllText((Join-Path $base "run-$id\record.json"), '{')
  Check 'a damaged record of a run that changed nothing is cleared' ((Restore-Exit) -eq 0) $script:said
  Check-Same 'after that' $before

  Case 'Rules and folders that are not of this helper'
  $null = New-NetFirewallRule -Name 'old-sweep' -DisplayName 'Sweep Local test, TCP' -Group 'SweepLocalTest' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 443
  $code = Restore-Exit
  Check 'a rule with the old group name and no record is reported, not removed' ($code -eq 3 -and @(Get-NetFirewallRule -Name 'old-sweep').Count -eq 1) $script:said
  Remove-NetFirewallRule -Name 'old-sweep'
  Check 'then the restore ends with 0' ((Restore-Exit) -eq 0) $script:said
  Check-Same 'after that' $before
  $null = New-Item -ItemType Directory $base; Set-Content "$base\theirs.txt" 'x'
  $h = Start-Helper (New-Id) (New-Parent) @('-Hosts')
  Check 'a folder of the same name with open permissions is not used' ((Get-Exit $h) -eq 3 -and (Test-Path "$base\theirs.txt") -and @(Get-ChildItem $base).Count -eq 1) (Get-Log $h)
  Remove-Item $base -Recurse -Force
  Check-Same 'after that' $before

  Case 'The hosts file itself'
  Stop-At 'hosts'; Remove-Item $hostsFile -Force
  Check 'missing after a crash: the recovery puts the file from before back' (Start-Recovery $id) @(Get-Status)
  Check-Same 'after that' $before
  Set-ItemProperty $hostsFile IsReadOnly $true
  $h = Start-Helper (New-Id) (New-Parent) @('-Hosts')
  Check 'read-only: the test does not start' ((Get-Exit $h) -eq 4) (Get-Log $h)
  Set-ItemProperty $hostsFile IsReadOnly $false
  Check-Same 'after that' $before

  Case 'What the window without administrator rights can see'
  $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts'); $null = Wait-State $id 'ready' $h
  $look = Join-Path $env:PUBLIC 'look.ps1'; $seen = Join-Path $env:PUBLIC 'look.txt'
  Set-Content $look @"
. '$env:PUBLIC\ready.ps1' -Library
`$o = @()
`$o += "administrator `$((New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole('Administrators'))"
`$o += "rules `$(@(Get-Rules).Count)"
`$o += "hosts `$((Get-HostsState).ours)"
`$o += "status `$((Get-HelperStatus '$id').state)"
`$o += "record `$(try { [IO.File]::ReadAllText('$base\run-$id\record.json').Length } catch { 'refused' })"
`$o += "write `$(try { [IO.File]::WriteAllText('$base\status.json', 'x'); 'yes' } catch { 'refused' })"
Set-Content '$seen' `$o
"@
  Copy-Item (Join-Path $lab 'ready.ps1') $env:PUBLIC
  # The same user with the administrator group switched off, as in a normal window.
  $null = & runas.exe /trustlevel:0x20000 "powershell.exe -NoProfile -ExecutionPolicy Bypass -File $look"
  for ($i = 0; $i -lt 60 -and -not (Test-Path $seen); $i++) { Start-Sleep -Seconds 1 }
  Start-Sleep -Seconds 1; $lines = @(Get-Content $seen)
  Check 'rules, hosts and status yes, the record no' (($lines -join '; ') -eq 'administrator False; rules 2; hosts True; status ready; record refused; write refused') $lines
  Stop-Process -Id $parent.Id -Force; $null = Get-Exit $h
  Check-Same 'after that' $before

  Case 'The launcher itself, with a made-up hotspot and made-up answers'
  . (Join-Path $lab 'ready.ps1') -Library -Run -Hosts
  $script:said = New-Object System.Collections.ArrayList
  function Write-Host { param($Object, $ForegroundColor, [switch]$NoNewline) $null = $script:said.Add("$Object") }
  $script:spot = 'Off'; $script:during = { }
  function Get-Hotspot { @{ state = $script:spot; band = 'TwoPointFourGigahertz'; manager = 'made up' } }
  function Set-Hotspot([bool]$On) { $script:spot = if ($On) { 'On' } else { 'Off' }; $true }
  function Test-Software { $script:node = $node }
  function Test-Ports { $script:nameService = $false }
  function Start-Sweep([string[]]$Arguments) { $p = New-Object psobject -Property @{ HasExited = $false }; $p | Add-Member -MemberType ScriptMethod -Name Kill -Value { } -PassThru }
  function Get-Answer([string]$Name) { @(Resolve-DnsName fake-one.ecouser.net -Type A | ForEach-Object { $_.IPAddress }) }
  function Ask-Owner([string]$Text) { if ($Text -match 'Type 1') { return '1' }; if ($Text -match 'end the test') { $script:inside = @(Get-Rules).Count; . $script:during } }
  foreach ($was in 'Off', 'On') {
    $script:spot = $was; $script:said.Clear(); $script:missing.Clear(); $script:inside = 0
    $r = @(Invoke-Test)[-1]
    Check "hotspot $($was): the test ran, then 'Everything is as before.'" ($r -eq 0 -and $script:inside -eq 2 -and $script:said -contains 'Everything is as before.' -and $script:spot -eq $was -and -not (Read-Note)) $script:said
    Check-Same 'after the launcher' $before
  }
  $script:spot = 'Off'; $script:said.Clear(); $script:missing.Clear()
  $script:during = { Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'ready-admin\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force } }
  $r = @(Invoke-Test)[-1]
  Check 'the helper is killed: Recovery pending with the next step, never "as before"' ($r -eq 1 -and $script:said -contains 'Recovery pending.' -and "$($script:said)" -match 'Next: [\s\S]*ready\.ps1 -Restore' -and $script:said -notcontains 'Everything is as before.' -and (Read-Note)) $script:said
  $script:said.Clear(); $script:missing.Clear()
  $r = @(Invoke-Test)[-1]
  Check 'no new test before the old one is put back' ($r -eq 1 -and "$($script:said)" -match 'NOT READY[\s\S]*earlier test' -and @(Get-Rules).Count -eq 2) $script:said
  $script:said.Clear()
  $r = @(Invoke-Restore)[-1]
  Check 'ready.ps1 -Restore puts it back' ($r -eq 0 -and $script:said -contains 'Everything is as before.' -and -not (Read-Note)) $script:said
  Check-Same 'after the launcher' $before
  $script:said.Clear(); $script:missing.Clear()
  $script:during = { Set-Text ((Get-Text) + "10.0.0.3 theirs.invalid`r`n") }
  $r = @(Invoke-Test)[-1]
  Check 'somebody else edits hosts: not "as before"' ($r -eq 1 -and "$($script:said)" -match 'Recovery pending\.[\s\S]*another program or person' -and $script:said -notcontains 'Everything is as before.') $script:said
  $script:said.Clear(); $r = @(Invoke-Restore)[-1]
  Check 'the restore names that change and keeps it' ($r -eq 0 -and "$($script:said)" -match 'That change was kept' -and (Get-Text) -match '10\.0\.0\.3 theirs\.invalid') $script:said
  Set-Text $hard; Check-Same 'after the edit is taken out by hand' $before
  Remove-Item Function:\Write-Host

  Case 'The default of ready.ps1 only looks'
  $out = & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File (Join-Path $PSScriptRoot 'ready.ps1') -NoHotspot | Out-String
  Check 'it ran and found this machine not ready' ($LASTEXITCODE -eq 1 -and $out -match 'Nothing is left from an earlier test' -and $out -match 'NOT READY') $out
  Check-Same 'after the inspection' $before

  Case 'Nobody does anything: Windows starts the recovery itself, 5 minutes after the time limit'
  Stop-At 'rule2' @('-Hosts', '-Seconds', '5')
  for ($i = 0; $i -lt 480 -and (Test-Path $base); $i++) { Start-Sleep -Seconds 1 }
  Check "it ran after $i seconds" (-not (Test-Path $base)) @(Get-Status)
  Check-Same 'after that' $before
} catch { Write-Output "FAIL stopped: $_"; Write-Output $_.ScriptStackTrace; $script:failed++ }
finally { $script:started | ForEach-Object { if (-not $_.HasExited) { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } }; [IO.File]::WriteAllBytes($hostsFile, $first) }
Write-Output ''
Write-Output "$($script:count) checks passed, $($script:failed) failed"
if ($script:failed) { exit 1 }
