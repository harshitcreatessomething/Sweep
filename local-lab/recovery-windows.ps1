# Proves the cleanup of ready-admin.ps1 with the real firewall, the real hosts file and the real Task Scheduler.
# Only for a disposable Windows machine of GitHub. It refuses to run anywhere else. No robot, no hotspot.
# The process that "started" the helper is made up, and so are the server names. The server is a stand-in that only
# holds the four ports, with the real time limit and the real watch over its launcher.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:OS -ne 'Windows_NT') { Write-Output 'Only for a disposable machine of GitHub. Nothing was done.'; exit 1 }

$hostsFile = Join-Path ([Environment]::SystemDirectory) 'drivers\etc\hosts'
$base = Join-Path $env:ProgramData 'Sweep'
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$lab = Join-Path $env:RUNNER_TEMP 'sweep lab\local-lab'   # with a space, as in many real paths
$null = New-Item -ItemType Directory -Force $lab
Copy-Item (Join-Path $PSScriptRoot 'ready-admin.ps1'), (Join-Path $PSScriptRoot 'ready.ps1') $lab
[IO.File]::WriteAllText((Join-Path (Split-Path $lab) 'local-server.cjs'), "if(process.argv.includes('--names'))console.log('fake-one.ecouser.net\nfake-two.ecouser.net\nnot a name')")
$standIn = @"
const {guard}=require($(ConvertTo-Json (Join-Path (Split-Path $PSScriptRoot) 'local-server.cjs')));guard()
const host='192.168.137.1',exclusive=true
for(const port of [443,8883])require('node:net').createServer().listen({port,host,exclusive})
for(const port of [53,123])require('node:dgram').createSocket('udp4').on('error',()=>{}).bind({port,address:host,exclusive})
"@
[IO.File]::WriteAllText((Join-Path (Split-Path $lab) 'server.cjs'), $standIn)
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
# A task that removes itself while Windows lists all of them is an error for Windows, not for this test.
function Get-Task([string]$Id) { Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -eq "Sweep recovery $Id" } }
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
  Stop-Process -Id $h.Id -Force -ErrorAction SilentlyContinue; $h.WaitForExit()
  Stop-Process -Id $p.Id -Force
  if (-not $there) { Check "reached step $Step" $false (Get-Log $h) }
}
# The two functions of the helper that read and set owner and permissions.
$tree = [Management.Automation.Language.Parser]::ParseFile($helper, [ref]$null, [ref]$null)
$tree.FindAll({ param($a) $a -is [Management.Automation.Language.FunctionDefinitionAst] -and $a.Name -in 'Get-Access', 'Set-Access' }, $true) | ForEach-Object { . ([scriptblock]::Create($_.Extent.Text)) }
$goodAccess = Get-Access $hostsFile
function Reset-Hosts([string]$Text) { Set-Text $Text; Set-Access $hostsFile $goodAccess }
# What a careful editor does: a new file, swapped in by name. It has another owner.
function Switch-Hosts([string]$Text) { [IO.File]::WriteAllBytes("$hostsFile.theirs", $latin.GetBytes($Text)); [IO.File]::Replace("$hostsFile.theirs", $hostsFile, [NullString]::Value) }
function Edit-Access { $null = & icacls.exe $hostsFile /grant '*S-1-5-32-546:(R)'; if ((Get-Access $hostsFile) -eq $goodAccess) { throw 'the permissions did not change' } }
function Get-Beside { @(Get-ChildItem -Force (Split-Path $hostsFile) -Filter 'hosts.sweep-*').Name -replace '^.*\.' -join ' ' }
function Get-Left([string]$Id) { "$(@(Get-Ours $Id).Count) rules, $([int](Get-Text).Contains("$Id, end")) block, $(@(Get-Task $Id).Count) task, folder $(Test-Path "$base\run-$Id"), beside hosts: $(Get-Beside)" }
# A restore that stands still at that step. Send-Go lets it go on.
function Start-Paused([string]$Step) { $script:pause = New-Id; $script:paused = Start-Script @('-Restore', '-Run', $script:pause, '-PauseAfter', $Step); Wait-State $script:pause "paused $Step" $script:paused }
function Send-Go([string]$Id) { Set-Content (Join-Path $lab "ready-go-$Id.tmp") 'go' }
function Clear-Go { Remove-Item (Join-Path $lab 'ready-go-*.tmp') }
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

  foreach ($step in 'record', 'recovery', 'compare', 'swap', 'hosts', 'rule1', 'rule2') {
    Case "The helper is killed after this step: $step"
    Stop-At $step
    $want = @{ record = 0, 0; recovery = 0, 0; compare = 0, 0; swap = 0, 1; hosts = 0, 1; rule1 = 1, 1; rule2 = 2, 1 }[$step]
    $now = @(Get-Ours $id).Count, [int](Get-Text).Contains("# Sweep Local test $id, end")
    Check "left behind: $($now[0]) rules, $($now[1]) hosts block" ("$now" -eq "$want")
    if ($step -eq 'record') { Check 'no change was made and no recovery is registered yet; a restore clears the record' (-not (Get-Task $id) -and (Restore-Exit) -eq 0) $script:said }
    else { Check 'the registered recovery ran and removed itself' (Start-Recovery $id) @(Get-Status) }
    Check-Same 'after the recovery' $before
  }

  Case 'The helper is killed during its own cleanup, after each step'
  foreach ($c in @(@('undo-rules', '0 rules, 1 block, 1 task, folder True, beside hosts: '), @('undo-hosts', '0 rules, 0 block, 1 task, folder True, beside hosts: '), @('undo-task', '0 rules, 0 block, 0 task, folder True, beside hosts: '))) {
    $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts', '-PauseAfter', $c[0])
    $ready = Wait-State $id 'ready' $h; $full = Get-Left $id
    Set-Content (Join-Path $lab "ready-stop-$id.tmp") 'stop'
    $there = Wait-State $id "paused $($c[0])" $h
    Stop-Process -Id $h.Id -Force; $h.WaitForExit(); Remove-Item (Join-Path $lab "ready-stop-$id.tmp")
    $left = Get-Left $id
    Check "$($c[0]): from two rules and the block to exactly this: $($c[1])" ($ready -and $there -and $full -eq '2 rules, 1 block, 1 task, folder True, beside hosts: ' -and $left -eq $c[1]) @($full, $left)
    if ($c[0] -eq 'undo-task') { Check 'a restore ends with 0' ((Restore-Exit) -eq 0) $script:said } else { Check 'the registered recovery ends it' (Start-Recovery $id) @(Get-Status) }
    Check-Same 'after that' $before
  }
  foreach ($c in @(@('compare', '0 rules, 1 block, 1 task, folder True, beside hosts: tmp'), @('swap', '0 rules, 0 block, 1 task, folder True, beside hosts: out'))) {
    Stop-At 'rule2'
    $there = Start-Paused $c[0]; Stop-Process -Id $script:paused.Id -Force; $script:paused.WaitForExit()
    $left = Get-Left $id
    Check "in the middle of the swap ($($c[0])): exactly this is left: $($c[1])" ($there -and $left -eq $c[1]) $left
    Check 'the registered recovery ends it' (Start-Recovery $id) @(Get-Status)
    Check-Same 'after that' $before
  }
  # And without any arrangement, at three moments. What is left differs from machine to machine and is only shown.
  foreach ($wait in 1000, 1500, 2000) {
    $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts'); $null = Wait-State $id 'ready' $h
    Set-Content (Join-Path $lab "ready-stop-$id.tmp") 'stop'; Start-Sleep -Milliseconds $wait
    Stop-Process -Id $h.Id -Force -ErrorAction SilentlyContinue; $h.WaitForExit()
    Remove-Item (Join-Path $lab "ready-stop-$id.tmp")
    $left = Get-Left $id; $code = Restore-Exit
    Check "killed after $wait ms (left: $left), then a restore ends with 0" ($code -eq 0) $script:said
    Check-Same 'after that' $before
  }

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

  Case 'The status file is being read at the moment it is written'
  $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts', '-PauseAfter', 'recovery'); $there = Wait-State $id 'paused recovery' $h
  $reader = [IO.File]::Open((Join-Path $base 'status.json'), 'Open', 'Read', 'Read'); Send-Go $id; Start-Sleep -Milliseconds 1000; $reader.Dispose()
  Check 'the helper waits a moment and still says that it is ready' ($there -and (Wait-State $id 'ready' $h)) (Get-Log $h)
  Clear-Go; Stop-Process -Id $parent.Id -Force; $null = Get-Exit $h
  Check-Same 'after that' $before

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
    @('with its start twice', { param($t) $t + "# Sweep Local test $id, start`r`n" }),
    @('without its marks, the lines still work', { param($t) $t -replace '(?m)^# Sweep Local test [^\n]*\n' }),
    @('without its marks and one line', { param($t) $t -replace '(?m)^# Sweep Local test [^\n]*\n' -replace '(?m)^192[^\n]*fake-one[^\n]*\n' }),
    @('with a line missing', { param($t) $t -replace '(?m)^192[^\n]*fake-one[^\n]*\n' }),
    @('with a line twice', { param($t) $t -replace '(?m)^(192[^\n]*fake-one[^\n]*\n)', '$1$1' }),
    @('with its lines in another order', { param($t) $t -replace '(?m)^(192[^\n]*fake-one[^\n]*\n)(192[^\n]*\n)', '$2$1' }),
    @('with a copy of a line outside', { param($t) $t + "192.168.137.1`tfake-one.ecouser.net  # copy`r`n" }),
    @('saved as another kind of text', { param($t) $latin.GetString([Text.Encoding]::Unicode.GetPreamble() + [Text.Encoding]::Unicode.GetBytes($t)) }))) {
    Stop-At 'rule2'
    $whole = Get-Text; $broken = & $damage[1] $whole; Set-Text $broken
    if ($broken -ceq $whole) { Check "$($damage[0]): the damage was made" $false }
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

  Case 'Lines for the same names that were there before the test'
  $prior = "192.168.137.1 fake-one.ecouser.net`r`n10.0.0.4 fake-two.ecouser.net`r`n$hard"
  Set-Text $prior; $middle = @(Get-Machine)
  Stop-At 'rule2'; Check 'the restore ends with 0' ((Restore-Exit) -eq 0) $script:said
  Check-Same 'they are still there' $middle
  Stop-At 'rule2'; $broken = (Get-Text) -replace '(?m)^# Sweep Local test [^\n]*\n'; Set-Text $broken
  Check 'without the marks, the lines of the test are still told apart from them: exit code 3, nothing changed, backup kept' ((Restore-Exit) -eq 3 -and (Get-Text) -ceq $broken -and $latin.GetString([IO.File]::ReadAllBytes("$base\run-$id\hosts.original")) -ceq $prior) $script:said
  Set-Text $prior; Check 'after the repair by hand the restore ends with 0' ((Restore-Exit) -eq 0) $script:said
  Check-Same 'they are still there' $middle
  Set-Text $hard; Check-Same 'after they are taken out' $before

  Case 'Somebody else changes the hosts file or its permissions in the moment of the swap'
  $new = "10.0.0.5 theirs.invalid`r`n"
  foreach ($way in 'another file', 'other permissions') {
    Stop-At 'rule2'
    $there = Start-Paused 'compare'
    if ($way -eq 'another file') { Switch-Hosts ($new + (Get-Text)); $want = $new + $hard } else { Edit-Access; $want = $hard }
    $access = Get-Access $hostsFile
    Send-Go $script:pause; $code = Get-Exit $script:paused; Clear-Go
    Check "$($way), cleanup: only the block is gone, theirs is kept with its owner and permissions" ($there -and $code -eq 0 -and (Get-Text) -ceq $want -and (Get-Access $hostsFile) -eq $access -and $access -ne $goodAccess -and -not (Get-Beside)) @($there, $code, (Get-Text), $access, (Get-Access $hostsFile), (Get-Log $script:paused))
    Reset-Hosts $hard; Check-Same 'after their change is taken back' $before
    $parent = New-Parent; $id = New-Id; $h = Start-Helper $id $parent @('-Hosts', '-PauseAfter', 'compare')
    $there = Wait-State $id 'paused compare' $h
    if ($way -eq 'another file') { Switch-Hosts $want } else { Edit-Access }
    $access = Get-Access $hostsFile
    Send-Go $id; $code = Get-Exit $h; Clear-Go
    Check "$($way), start: the test does not start, theirs is kept" ($there -and $code -eq 4 -and (Get-Text) -ceq $want -and (Get-Access $hostsFile) -eq $access -and -not (Get-Beside)) @($there, $code, (Get-Text), (Get-Log $h))
    Reset-Hosts $hard; Check-Same 'after their change is taken back' $before
  }
  # Twice in one swap: the file that came out is not the expected one, and neither is the one in its place.
  foreach ($way in 'go', 'kill') {
    Stop-At 'rule2'; $backup = Join-Path $base "run-$id\hosts.original"
    $there = Start-Paused 'swap'
    [IO.File]::WriteAllBytes("$hostsFile.sweep-$id.out", $latin.GetBytes("# one`r`n" + $hard)); Switch-Hosts ("# two`r`n" + $hard)
    if ($way -eq 'go') { Send-Go $script:pause; $code = Get-Exit $script:paused; Clear-Go } else { Stop-Process -Id $script:paused.Id -Force; $script:paused.WaitForExit(); $code = Restore-Exit }
    $beside = if ($way -eq 'go') { "$hostsFile.sweep-$id.later" } else { "$hostsFile.sweep-$id.out" }
    $all = @((Get-Text), $(if (Test-Path $beside) { $latin.GetString([IO.File]::ReadAllBytes($beside)) })) | Sort-Object
    Check "changed twice ($way): exit code 3, both files and the backup are kept and named" ($there -and $code -eq 3 -and $all[0] -ceq "# one`r`n$hard" -and $all[1] -ceq "# two`r`n$hard" -and (Test-Path $backup) -and (Get-Task $id) -and "$((Get-Status).text)".Contains($beside) -and "$((Get-Status).text)".Contains($backup)) @($there, $code, $all, (Get-Status))
    Check 'a second restore changes nothing' ((Restore-Exit) -eq 3 -and (Test-Path $beside) -and (Test-Path $backup)) $script:said
    Remove-Item $beside -Force; Reset-Hosts $hard  # what the message asks for
    Check 'after the repair by hand the restore ends with 0' ((Restore-Exit) -eq 0) $script:said
    Check-Same 'after that' $before
  }
  Stop-At 'rule2'; Edit-Access; $access = Get-Access $hostsFile
  Check 'other permissions during the test are kept' ((Restore-Exit) -eq 0 -and (Get-Text) -ceq $hard -and (Get-Access $hostsFile) -eq $access) @($script:said, (Get-Access $hostsFile))
  Stop-At 'rule2'; Set-Text $hard
  Check 'also when the block is already gone' ((Restore-Exit) -eq 0 -and (Get-Access $hostsFile) -eq $access) @($script:said, (Get-Access $hostsFile))
  Reset-Hosts $hard; Check-Same 'after they are taken back' $before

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
  Stop-At 'rule2'; [IO.File]::WriteAllText((Join-Path $base "run-$id\record.json"), '{')
  Get-Ours $id | Remove-NetFirewallRule; Set-Text ((Get-Text) -replace '(?m)^# Sweep Local test [^\n]*\n')
  Check 'a damaged record and lines without marks: exit code 3, the backup is kept' ((Restore-Exit) -eq 3 -and (Test-Path "$base\run-$id\hosts.original") -and (Get-Text) -match 'fake-two') $script:said
  Set-Text $hard; Check 'then the restore ends with 0' ((Restore-Exit) -eq 0) $script:said
  Check-Same 'after that' $before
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

  Case 'The launcher itself, with a made-up hotspot, made-up answers and a stand-in for the server'
  # The address of the hotspot, on the inner network of this machine. It leads nowhere and is gone with the machine.
  $null = New-NetIPAddress -InterfaceIndex 1 -IPAddress 192.168.137.1 -PrefixLength 32 -PolicyStore ActiveStore
  for ($i = 0; $i -lt 60 -and "$((Get-NetIPAddress -IPAddress 192.168.137.1).AddressState)" -ne 'Preferred'; $i++) { Start-Sleep -Milliseconds 500 }
  . (Join-Path $lab 'ready.ps1') -Library -Run -Hosts
  $script:said = New-Object System.Collections.ArrayList
  function Write-Host { param($Object, $ForegroundColor, [switch]$NoNewline) $null = $script:said.Add("$Object") }
  $script:spot = 'Off'; $script:during = { }
  function Get-Hotspot { @{ state = $script:spot; band = 'TwoPointFourGigahertz'; manager = 'made up' } }
  function Set-Hotspot([bool]$On) { $script:spot = if ($On) { 'On' } else { 'Off' }; $true }
  function Test-Software { $script:node = $node }
  function Test-Ports { $script:nameService = $false }
  function Get-Answer([string]$Name) { @(Resolve-DnsName fake-one.ecouser.net -Type A | ForEach-Object { $_.IPAddress }) }
  function Ask-Owner([string]$Text) { if ($Text -match 'Type 1') { return '1' }; if ($Text -match 'end the test') { $script:inside = @(Get-Rules).Count; $script:ports = @(Get-ServerPorts $t.sweep.Id); . $script:during } }
  foreach ($was in 'Off', 'On') {
    $script:spot = $was; $script:said.Clear(); $script:missing.Clear(); $script:inside = 0
    $r = @(Invoke-Test)[-1]
    Check "hotspot $($was): the test ran, then 'Everything is as before.'" ($r -eq 0 -and $script:inside -eq 2 -and $script:said -contains 'Everything is as before.' -and $script:spot -eq $was -and -not (Read-Note)) $script:said
    Check "the server had its ports ($($script:ports -join ', ')), now none is open" (443 -in $script:ports -and 8883 -in $script:ports -and -not @(Get-ServerPorts).Count)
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
  $script:said.Clear(); $script:missing.Clear(); $script:during = { Edit-Access }
  $r = @(Invoke-Test)[-1]
  Check 'somebody else changes the permissions: named, not "as before"' ($r -eq 1 -and "$($script:said)" -match 'Recovery pending\.[\s\S]*permissions are not the same' -and $script:said -notcontains 'Everything is as before.') $script:said
  $script:said.Clear(); $r = @(Invoke-Restore)[-1]
  Check 'the restore keeps them' ($r -eq 0 -and "$($script:said)" -match 'That change was kept' -and (Get-Access $hostsFile) -ne $goodAccess) $script:said
  Reset-Hosts $hard; Check-Same 'after they are taken back' $before
  $script:said.Clear(); $script:missing.Clear(); $script:during = { Set-Text ((Get-Text) -replace '(?m)^# Sweep Local test [^\n]*\n') }
  $r = @(Invoke-Test)[-1]
  Check 'the marks are gone, the lines still work: pending' ($r -eq 1 -and $script:said -contains 'Recovery pending.' -and $script:said -notcontains 'Everything is as before.') $script:said
  $script:said.Clear(); $r = @(Invoke-Restore)[-1]
  Check 'the restore says the same, and the note and the backup stay' ($r -eq 1 -and "$($script:said)" -match 'Recovery pending\.[\s\S]*hosts\.original' -and "$($script:said)" -notmatch 'is left on this PC' -and (Read-Note) -and @(Get-ChildItem "$base\run-*\hosts.original").Count -eq 1 -and (Get-Text) -match 'fake-two') $script:said
  Set-Text $hard; $script:said.Clear(); $r = @(Invoke-Restore)[-1]
  Check 'after the repair by hand it is clean' ($r -eq 0 -and -not (Read-Note)) $script:said
  Check-Same 'after that' $before

  Case 'Nobody presses Enter'
  $limit = 40; $script:said.Clear(); $script:missing.Clear(); $script:seen = $null
  $script:during = {
    $clock = [Diagnostics.Stopwatch]::StartNew(); $running = -not $t.sweep.HasExited
    $ended = $t.sweep.WaitForExit(60000); $after = [int]$clock.Elapsed.TotalSeconds
    $rules = @(Get-Rules).Count; $open = @(Get-ServerPorts).Count
    $script:seen = "running $running, ended $ended with $($t.sweep.ExitCode), ports $open"; $script:when = "after $after seconds, with $rules rules still there"
    $script:helperEnded = $t.admin.WaitForExit(60000); $script:rulesLeft = @(Get-Rules).Count
  }
  $r = @(Invoke-Test)[-1]; $limit = 1500
  Check "the server ends by itself and its ports close, not later than the helper ($($script:when))" ($script:seen -eq 'running True, ended True with 0, ports 0' -and $script:helperEnded -and $script:rulesLeft -eq 0) @($script:seen, $script:said)
  Check 'with Enter much later: everything is as before' ($r -eq 0 -and $script:said -contains 'Everything is as before.') $script:said
  Check-Same 'after that' $before

  Case 'A server that exits at once'
  [IO.File]::WriteAllText((Join-Path (Split-Path $lab) 'server.cjs'), 'process.exit(1)')
  $script:said.Clear(); $script:missing.Clear(); $script:inside = 'not asked'
  $r = @(Invoke-Test)[-1]
  Check 'the test stops before step B and puts everything back' ($r -eq 1 -and $script:inside -eq 'not asked' -and "$($script:said)" -match 'local server did not start' -and $script:said -contains 'Everything is as before.') $script:said
  [IO.File]::WriteAllText((Join-Path (Split-Path $lab) 'server.cjs'), $standIn)
  Check-Same 'after that' $before

  Case 'A restore ends the server of that test and no other program'
  $child = Start-Sweep @('server.cjs', '--local', '--until', "$([DateTimeOffset]::UtcNow.AddMinutes(20).ToUnixTimeMilliseconds())"); $script:started += $child
  Check 'it listens' (Wait-For { Test-Listening $child } 15)
  $now = Get-HostsState; $note = @{ run = New-Id; hotspotOn = $false; hosts = $now.hash; names = $now.names; way = ''; server = "$($child.Id) $($child.StartTime.ToUniversalTime().Ticks - 10000000)" }
  $script:spot = 'Off'; Save-Note $note $true; $script:said.Clear(); $r = @(Invoke-Restore)[-1]
  Check 'the same ID with another start time: not ended, but its open ports are pending' ($r -eq 1 -and -not $child.HasExited -and "$($script:said)" -match 'Recovery pending\.[\s\S]*still listens[^\n]*443, 8883' -and (Read-Note)) $script:said
  $note.server = Get-ServerId $child; Save-Note $note $false; $script:said.Clear(); $r = @(Invoke-Restore)[-1]
  Check 'the very same process: ended, ports closed, then "as before"' ($r -eq 0 -and $child.HasExited -and -not @(Get-ServerPorts).Count -and $script:said -contains 'Everything is as before.' -and -not (Read-Note)) $script:said
  Check-Same 'after that' $before

  Case 'Two windows, and a window that is killed'
  $drive = Join-Path $lab 'drive.ps1'; $signs = Join-Path $env:RUNNER_TEMP 'signs'; $null = New-Item -ItemType Directory $signs
  Set-Content $drive @"
. '$lab\ready.ps1' -Library -Run -Hosts
`$script:spot = 'Off'
function Get-Hotspot { @{ state = `$script:spot; band = 'TwoPointFourGigahertz'; manager = 'made up' } }
function Set-Hotspot([bool]`$On) { `$script:spot = if (`$On) { 'On' } else { 'Off' }; `$true }
function Test-Software { `$script:node = '$node' }
function Test-Ports { `$script:nameService = `$false }
function Get-Answer([string]`$Name) { '192.168.137.1' }
function Ask-Owner([string]`$Text) {
  if (`$Text -match 'Type 1') { Set-Content '$signs\A' 'x'; while (-not (Test-Path '$signs\go')) { Start-Sleep -Milliseconds 200 }; return '1' }
  Set-Content '$signs\B' 'x'; Start-Sleep 900
}
Invoke-Alone { Invoke-Test }
"@
  function Wait-Sign([string]$Name) { for ($i = 0; $i -lt 300; $i++) { if (Test-Path "$signs\$Name") { return $true }; if ($window.HasExited) { return $false }; Start-Sleep -Milliseconds 200 }; $false }
  function Start-Window([string[]]$More) { & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File (Join-Path $lab 'ready.ps1') @More | Out-String; $LASTEXITCODE }
  $window = Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', "`"$drive`"" -WindowStyle Hidden -PassThru; $null = $window.Handle; $script:started += $window
  Check 'the first window waits at question A, before any administrator' ((Wait-Sign 'A') -and (Read-Note) -and -not @(Get-Rules).Count -and -not (Test-Path $base))
  $noteText = [IO.File]::ReadAllText((Get-NotePath))
  foreach ($more in '-Restore', '-Run', '-NoHotspot') {
    $out = @(Start-Window $more)
    Check "a second window ($more) says so and changes nothing" ($out[-1] -eq 1 -and "$out" -match 'Another window of Sweep is at work' -and "$out" -notmatch 'Windows asks for permission|ok  ' -and [IO.File]::ReadAllText((Get-NotePath)) -ceq $noteText -and -not $window.HasExited) $out
  }
  Set-Content "$signs\go" 'x'
  $atB = Wait-Sign 'B'; $id, $ticks = "$((Read-Note).server)" -split ' '
  Check 'the first one goes on to step B, with its server' ($atB -and @(Get-Rules).Count -eq 2 -and @(Get-ServerPorts $id).Count -ge 2)
  $server = Get-Process -Id $id; $null = $server.Handle
  Stop-Process -Id $window.Id -Force
  Check 'the window is killed: its server ends by itself and the ports close' ($server.WaitForExit(10000) -and -not @(Get-ServerPorts).Count)
  Check 'the helper ends as well' (Wait-For { -not @(Get-Rules).Count -and -not (Test-Path $base) } 60) @(Get-Status)
  $script:spot = 'Off'; $script:said.Clear(); $r = @(Invoke-Alone { Invoke-Restore })[-1]
  Check 'the name of the dead window is free, and a restore ends with "as before"' ($r -eq 0 -and $script:said -contains 'Everything is as before.' -and -not (Read-Note)) $script:said
  Remove-Item $drive; Check-Same 'after both windows' $before
  Remove-Item Function:\Write-Host

  Case 'The default of ready.ps1 only looks'
  $out = & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File (Join-Path $PSScriptRoot 'ready.ps1') -NoHotspot | Out-String
  Check 'it ran and found this machine not ready' ($LASTEXITCODE -eq 1 -and $out -match 'The local server passed its safety test' -and $out -match 'Nothing is left from an earlier test' -and $out -match 'NOT READY') $out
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
