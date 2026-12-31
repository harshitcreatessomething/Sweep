# Is this PC ready to be the server of the Cube, without Yeedi's cloud?
#   powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1          checks, then puts everything back
#   powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Run     the ten-minute test, see docs\LOCAL-TEN-MINUTES.md
#   powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Restore only after a crash: puts back what -Run changed
# The check needs no administrator. -Run asks once, because Windows blocks incoming connections otherwise.
# What -Run changes and how it is taken back, also after a crash: see the top of ready-admin.ps1.
# It never touches the router, the robot's firmware or the saved Yeedi sign-in, and shows no Wi-Fi name or password.
param(
  [switch]$Run,
  [switch]$Commands,   # with -Run: allow buttons that move the Cube. Without it the page can only read.
  [switch]$Hosts,      # with -Run: use the hosts file if Windows keeps port 53 for itself
  [switch]$NoHotspot,  # check without turning the hotspot on
  [switch]$Yes,        # do not ask before the hotspot is turned on for the check
  [switch]$Restore,
  [switch]$Library     # for ready-test.ps1: define the functions and stop
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$app = Split-Path $PSScriptRoot
$address = '192.168.137.1'
$group = 'SweepLocalTest'; $mark = '# Sweep Local test'
$again = 'powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Restore'
$limit = 1500  # seconds, for the helper and for the local server
$script:missing = New-Object System.Collections.ArrayList
$script:notes = New-Object System.Collections.ArrayList

function Good([string]$Text) { Write-Host "  ok       $Text" -ForegroundColor Green }
function Missing([string]$Text) { $null = $script:missing.Add($Text); Write-Host "  MISSING  $Text" -ForegroundColor Yellow }
function Note([string]$Text) { $null = $script:notes.Add($Text); Write-Host "  note     $Text" }

# --- Windows parts. ready-test.ps1 replaces these. ---
function Get-NodePath { (Get-Command node.exe, node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
function Invoke-Node([string[]]$Arguments) {
  # Native error text must not stop the script.
  $before = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { Push-Location $app; $text = (& $script:node @Arguments 2>&1 | Out-String); return @{ code = $LASTEXITCODE; text = $text.Trim() } }
  finally { Pop-Location; $ErrorActionPreference = $before }
}
function Install-Parts {
  $before = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { Push-Location $app; & npm.cmd ci --ignore-scripts --no-audit --no-fund 2>&1 | Out-Null; return $LASTEXITCODE -eq 0 }
  finally { Pop-Location; $ErrorActionPreference = $before }
}
function Get-Hotspot {
  $null = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
  $null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
  $online = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
  if (-not $online) { return @{ state = 'no internet' } }
  $can = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::GetTetheringCapabilityFromConnectionProfile($online)
  if ("$can" -ne 'Enabled') { return @{ state = "$can" } }
  $manager = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($online)
  $band = 'unknown'
  try { $band = "$($manager.GetCurrentAccessPointConfiguration().Band)" } catch { }
  return @{ state = "$($manager.TetheringOperationalState)"; band = $band; manager = $manager; devices = [int]$manager.ClientCount }
}
function Set-Hotspot([bool]$On) {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $spot = Get-Hotspot
  if (-not $spot.manager) { return $false }
  $operation = if ($On) { $spot.manager.StartTetheringAsync() } else { $spot.manager.StopTetheringAsync() }
  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
  $task = $asTask.MakeGenericMethod([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]).Invoke($null, @($operation))
  $null = $task.Wait(30000)
  return $task.IsCompleted -and "$($task.Result.Status)" -eq 'Success'
}
function Test-Address { [bool](Get-NetIPAddress -IPAddress $address -ErrorAction SilentlyContinue) }
# Every rule of Sweep that is in force. An answer without any rule at all is a failure, not a clean PC.
function Get-Rules {
  $all = @(Get-NetFirewallRule -PolicyStore ActiveStore -ErrorAction Stop)
  if (-not $all.Count) { throw 'Windows did not list its firewall rules.' }
  $all | Where-Object { "$($_.Group)" -like "$group*" }
}
function Get-HostsState {
  $path = Join-Path ([Environment]::SystemDirectory) 'drivers\etc\hosts'
  $latin = [Text.Encoding]::GetEncoding(28591)
  $data = [IO.File]::ReadAllBytes($path); $text = $latin.GetString($data)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $hash = [BitConverter]::ToString($sha.ComputeHash([byte[]]($data + $latin.GetBytes((Get-Acl -LiteralPath $path).Sddl)))) } finally { $sha.Dispose() }
  # Lines for names of Yeedi, whoever wrote them.
  $names = foreach ($line in @($text -split '\r\n|\n|\r') -match 'ecouser\.net') {
    $word = @(($line -replace '^\xEF\xBB\xBF' -replace '#.*').Trim() -split '\s+')
    for ($i = 1; $i -lt $word.Count; $i++) { if ($word[$i] -like '*.ecouser.net') { "$($word[0]) $($word[$i])" } }
  }
  return @{ hash = $hash; ours = $text.Contains($mark); names = @($names) -join '|' }
}
# What there was before the test, for the case that this window dies: no name, no password, no address.
function Get-NotePath { Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Sweep\ready-before.json' }
function Read-Note {
  $path = Get-NotePath
  if (-not (Test-Path -LiteralPath $path)) { return $null }
  try { $n = [IO.File]::ReadAllText($path) | ConvertFrom-Json } catch { $n = $null }
  if (-not $n -or $n.hotspotOn -isnot [bool] -or -not $n.hosts) { return @{ damaged = $true } }
  return @{ run = "$($n.run)"; hotspotOn = $n.hotspotOn; hosts = "$($n.hosts)"; names = "$($n.names)"; way = "$($n.way)"; server = "$($n.server)" }
}
function Save-Note($Note, [bool]$First) {
  $path = Get-NotePath
  $null = [IO.Directory]::CreateDirectory((Split-Path $path))
  # The first time it must not exist: a second window that starts at the same moment stops here.
  $s = New-Object IO.FileStream($path, $(if ($First) { [IO.FileMode]::CreateNew } else { [IO.FileMode]::Create }))
  try { $data = [Text.Encoding]::UTF8.GetBytes(($Note | ConvertTo-Json)); $s.Write($data, 0, $data.Length); $s.Flush($true) } finally { $s.Dispose() }
}
function Remove-Note { $path = Get-NotePath; if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path } }
function Test-Blocked {
  $rules = @(Get-NetFirewallApplicationFilter -Program $script:node -ErrorAction SilentlyContinue | Get-NetFirewallRule -ErrorAction SilentlyContinue)
  return [bool]@($rules | Where-Object { "$($_.Direction)" -eq 'Inbound' -and "$($_.Action)" -eq 'Block' -and "$($_.Enabled)" -eq 'True' }).Count
}
function Start-Admin([string[]]$Extra) {
  $list = @('-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', ('"' + (Join-Path $PSScriptRoot 'ready-admin.ps1') + '"')) + $Extra
  Start-Process -FilePath powershell.exe -Verb RunAs -WindowStyle Minimized -ArgumentList $list -PassThru
}
# The exit code of the helper, or nothing if it is still at work after that time.
function Wait-Admin($Admin, [int]$Seconds) { try { if ($Admin.WaitForExit($Seconds * 1000)) { return $Admin.ExitCode } } catch { }; return $null }
function Test-Ended($Admin) { try { $Admin.HasExited } catch { $false } }
# What the helper of this run says about itself: after a step, ready, or pending with what to do.
function Get-HelperStatus([string]$Id) {
  try { $a = [IO.File]::ReadAllText((Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'Sweep\status.json')) | ConvertFrom-Json } catch { return $null }
  if ($a.run -eq $Id) { return $a }
  return $null
}
function Get-StartTicks { (Get-Process -Id $PID).StartTime.ToUniversalTime().Ticks }
function Send-Stop([string]$Id) { Set-Content -LiteralPath (Join-Path $PSScriptRoot "ready-stop-$Id.tmp") -Value 'stop' }
function Clear-Stop([string]$Id) { Remove-Item -LiteralPath (Join-Path $PSScriptRoot "ready-stop-$Id.tmp") -ErrorAction SilentlyContinue }
function Get-Answer([string]$Name) { @(Resolve-DnsName -Name $Name -Server $address -Type A -DnsOnly -QuickTimeout -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress } | ForEach-Object { $_.IPAddress }) }
# This window holds the input of the server open and never writes to it. When the window dies, Windows closes
# the input, and the server ends itself. See guard in local-server.cjs.
function Start-Sweep([string[]]$Arguments) {
  $info = New-Object Diagnostics.ProcessStartInfo($script:node, ($Arguments -join ' '))
  $info.WorkingDirectory = $app; $info.UseShellExecute = $false; $info.RedirectStandardInput = $true
  [Diagnostics.Process]::Start($info)
}
function Get-ServerId($Process) { "$($Process.Id) $($Process.StartTime.ToUniversalTime().Ticks)" }
# The server of that test, if it still runs. An ID can be used again, so the start time must match as well.
function Get-Server([string]$Server) {
  $id, $ticks = $Server -split ' '
  Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { "$($_.Id)" -eq $id -and -not $_.HasExited -and "$($_.StartTime.ToUniversalTime().Ticks)" -eq $ticks }
}
# The ports of the test that Node.js holds on the address of the hotspot. With an ID: only that process.
function Get-ServerPorts([int]$Id) {
  $all = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.LocalPort -in 443, 8883 }) + @(Get-NetUDPEndpoint -ErrorAction Stop | Where-Object { $_.LocalPort -in 53, 123 })
  $ids = if ($Id) { $Id } else { @(Get-Process -Name node -ErrorAction SilentlyContinue).Id }
  $all | Where-Object { "$($_.LocalAddress)" -eq $address -and $_.OwningProcess -in $ids } | ForEach-Object { [int]$_.LocalPort }
}
function Test-Listening($Process) { $open = @(Get-ServerPorts $Process.Id); return 443 -in $open -and 8883 -in $open }
# One window of Sweep at a time on this PC, from its first look to its last. Windows frees the name when the window dies.
function Enter-Alone {
  try { $script:alone = New-Object Threading.Mutex($false, 'Global\SweepLocalWindow'); return $script:alone.WaitOne(0) }
  catch { return $_.Exception.GetBaseException() -is [Threading.AbandonedMutexException] }
}
function Exit-Alone { $script:alone.ReleaseMutex(); $script:alone.Dispose() }
function Ask-Owner([string]$Text) { Read-Host $Text }
# --- end of the Windows parts ---

function Wait-For([scriptblock]$Check, [int]$Seconds) {
  for ($i = 0; $i -lt $Seconds * 2; $i++) { if (& $Check) { return $true }; Start-Sleep -Milliseconds 500 }
  return $false
}

function Test-Software {
  Write-Host '1. Sweep on this PC'
  $script:node = Get-NodePath
  if (-not $script:node) { Missing 'Node.js 24. Install it from nodejs.org.'; return }
  $version = (Invoke-Node @('--version')).text
  if ($version -notmatch '^v24\.') { Missing "Node.js 24. This PC has $version."; return }
  Good "Node.js $version"
  if (-not (Test-Path (Join-Path $app 'node_modules/mqtt-packet'))) {
    Write-Host '  Fetching the fixed set of parts (one time)...'
    if (-not (Install-Parts)) { Missing 'The parts of Sweep. "npm ci --ignore-scripts" failed.'; return }
  }
  $test = Invoke-Node @('--test', 'local-server-test.cjs')
  if ($test.code -eq 0) { Good 'The local server passed its safety test with a simulated Cube' } else { Missing 'The safety test of the local server failed on this PC. Do not go on.' }
}

# Only looks. Something left from an earlier test comes first.
function Test-Leftovers {
  try { $left = @(Get-Rules).Count -or (Get-HostsState).ours -or (Read-Note) }
  catch { Missing 'Windows did not show its firewall rules or its hosts file. They cannot be compared after the test.'; return }
  if ($left) { Missing "The end of an earlier test, or it is still running. Close its window, wait a minute, then run: $again" }
  else { Good 'Nothing is left from an earlier test' }
}

function Test-Wifi {
  Write-Host '2. The hotspot of this PC'
  try { $spot = Get-Hotspot } catch { Missing 'Windows did not say whether it can make a hotspot. Look at Settings > Network & internet > Mobile hotspot.'; return $null }
  if ($spot.state -eq 'no internet') { Missing 'An internet connection. Windows only makes a hotspot while it has one.'; return $null }
  if (-not $spot.manager) { Missing "A hotspot. Windows says: $($spot.state). The PC needs a Wi-Fi adapter, also if it uses a cable."; return $null }
  Good "This PC can make a hotspot (now: $($spot.state))"
  if ($spot.band -eq 'TwoPointFourGigahertz') { Good 'The hotspot uses 2.4 GHz' }
  else { Missing "2.4 GHz. In Settings > Mobile hotspot > Edit, set the band to 2.4 GHz (now: $($spot.band)). The Cube is not known to use 5 GHz." }
  return $spot
}

function Test-Ports {
  Write-Host '3. Room for the local server'
  if (-not (Wait-For { Test-Address } 15)) { Missing "The hotspot did not get its usual address $address."; return }
  $answer = Invoke-Node @('local-server.cjs', '--ports')
  if ($answer.code -ne 0) { Missing 'The ports could not be checked.'; return }
  $ports = $answer.text | ConvertFrom-Json
  foreach ($p in @(@('mqtt', 8883), @('web', 443))) {
    if ($ports.($p[0]) -eq 'free') { Good "Port $($p[1]) is free" } else { Missing "Port $($p[1]). Another program uses it ($($ports.($p[0])))." }
  }
  $script:nameService = $ports.dns -eq 'free'
  if ($script:nameService) { Good 'Port 53 is free, so this PC can tell the Cube where its server is' }
  elseif ($Hosts) { Note 'Windows keeps port 53. The hosts file will be used instead, and is checked before the Cube is asked to do anything.' }
  else { Missing 'Port 53. Windows keeps it for its hotspot. The second way is "-Run -Hosts", which edits the hosts file during the test.' }
  if ($ports.time -ne 'free') { Note 'Port 123 is taken. The Cube may keep a wrong clock. Sweep can work with that.' }
  if (Test-Blocked) { Missing 'A Windows firewall rule blocks Node.js. Remove that rule in "Windows Defender Firewall > Advanced settings > Inbound rules".' }
  else { Good 'No firewall rule blocks Node.js' }
  if ($Run) { return }
  Note 'The test will ask once for administrator, for two firewall rules that only the hotspot can use and that are removed at the end.'
}

function Show-Result {
  Write-Host ''
  if ($script:missing.Count) {
    Write-Host 'NOT READY. Missing:' -ForegroundColor Yellow
    foreach ($m in $script:missing) { Write-Host "  - $m" }
    return 1
  }
  Write-Host 'READY. Nobody knows yet whether the Cube will accept this PC. That is what the test is for.' -ForegroundColor Green
  return 0
}

function Invoke-Check {
  $mine = $false
  try {
    Test-Software
    Test-Leftovers
    $spot = Test-Wifi
    if ($spot -and $script:node) {
      $on = $spot.state -eq 'On'
      if (-not $on -and -not $NoHotspot) {
        if ($Yes -or (Ask-Owner '  Turn the hotspot on for about 20 seconds to check the ports? It is turned off again. (y/n)') -match '^[yY]') {
          $mine = $true
          $on = Set-Hotspot $true
          if (-not $on) { Missing 'Windows could not turn the hotspot on. Try the switch in Settings > Mobile hotspot.' }
        }
      }
      if ($on) { Test-Ports } elseif (-not $mine) { Missing 'The port check. It needs the hotspot to be on.' }
    }
  } finally {
    if ($mine) {
      try { $off = Set-Hotspot $false } catch { $off = $false }
      if ($off) { Write-Host '  The hotspot is off again.' } else { Missing 'The hotspot did not go off again. Turn it off in Settings > Network & internet > Mobile hotspot, then run this check once more.' }
    }
  }
  return (Show-Result)
}

# From Yeedi's manual of the plain Cube. The same two buttons, held longer, erase the robot.
function Show-Buttons {
  Write-Host '      For that, press SPOT and HOME on the Cube together and let go at the first tone, after about 2 seconds.'
  Write-Host '      NEVER hold them for 5 seconds. That is a factory reset. It can erase the map and more.'
  Write-Host '      This is not confirmed for the Cube Pro S1. If the Cube says or shows anything else, let go and stop.'
}
function Say([string]$Text) { Write-Host $Text -ForegroundColor Yellow }

# The test itself. $t remembers what Complete-Test has to put back.
function Invoke-Steps($t) {
  Test-Software
  Test-Leftovers
  $spot = Test-Wifi
  if ($spot -and -not $script:missing.Count) {
    # First the note, then the first change.
    $now = Get-HostsState
    $t.before = @{ run = $t.run; hotspotOn = $spot.state -eq 'On'; hosts = $now.hash; names = $now.names; way = ''; server = '' }
    try { Save-Note $t.before $true } catch { $t.before = $null; Missing 'A note about how this PC was before. Another Sweep test may have started just now.' }
    if ($t.before -and -not $t.before.hotspotOn -and -not (Set-Hotspot $true)) { Missing 'Windows could not turn the hotspot on.' }
  }
  if (-not $script:missing.Count) { Test-Ports }
  if ($script:missing.Count) { return (Show-Result) }
  Write-Host ''
  Write-Host 'A. How does the Cube get onto the hotspot?' -ForegroundColor Cyan
  Write-Host '   1  Recommended. The hotspot has the same name and password as your home Wi-Fi. Nothing in the Cube changes.'
  Write-Host '      Other devices near this PC may join it by mistake and have no internet until the test ends.'
  Write-Host '   2  Only if 1 is not possible. You change the Wi-Fi of the Cube in the Yeedi app, now and once more at the end.'
  Show-Buttons
  $way = "$(Ask-Owner '   Type 1 or 2, or q to stop')".Trim()
  if ($way -notin '1', '2') { Write-Host 'Stopped.'; return 2 }
  $t.before.way = $way
  Save-Note $t.before $false
  if ($way -eq '2') {
    Write-Host '   Change the Wi-Fi now. Yeedi still works normally through the hotspot.'
    Show-Buttons
    if ((Ask-Owner '   Press Enter when the Yeedi app shows the Cube online again, or type q to stop') -match '^[qQ]') { return 2 }
  }
  $extra = @('-Run', $t.run, '-ParentId', "$PID", '-ParentStart', "$(Get-StartTicks)", '-Node', ('"' + $script:node + '"'), '-Seconds', "$limit")
  if (-not $script:nameService) { $extra += '-Hosts' }
  if ($t.before.hotspotOn) { $extra += '-HotspotWasOn' }
  try { $t.admin = Start-Admin $extra } catch { Say 'Windows did not get your permission.'; return 2 }
  # A little earlier than the helper, which starts to count at about this moment.
  $until = [DateTimeOffset]::UtcNow.AddSeconds($limit - 5).ToUnixTimeMilliseconds()
  $ready = Wait-For { (Test-Ended $t.admin) -or "$((Get-HelperStatus $t.run).state)" -eq 'ready' } 90
  if (-not $ready -or (Test-Ended $t.admin)) { Say 'The helper with administrator rights did not say that it is ready. Stopping.'; return 1 }
  if (@(Get-Rules | Where-Object { $_.Group -eq "$group-$($t.run)" }).Count -ne 2) { Say 'The firewall rules did not appear. Stopping.'; return 1 }
  if ($script:nameService) { $env:SWEEP_LOCAL_DNS = 'on' }
  else {
    $env:SWEEP_LOCAL_DNS = 'off'
    # Do not trouble the Cube if the hotspot does not use the hosts file.
    if (-not (Wait-For { $a = @(Get-Answer 'mq-ww.ecouser.net'); $a.Count -eq 1 -and $a[0] -eq $address } 10)) { Say 'STOP. The hotspot does not use the hosts file. There is no way to lead the Cube to this PC.'; return 1 }
  }
  $arguments = @('server.cjs', '--local', '--until', "$until")
  if (-not $Commands) { $arguments += '--inspect-robot' }
  $t.sweep = Start-Sweep $arguments
  $t.before.server = Get-ServerId $t.sweep
  Save-Note $t.before $false
  $null = Wait-For { $t.sweep.HasExited -or (Test-Listening $t.sweep) } 15
  if ($t.sweep.HasExited -or -not (Test-Listening $t.sweep)) { Say 'The local server did not start. Leave the Cube alone. Stopping.'; return 1 }
  Write-Host ''
  Write-Host 'B. Next to this PC, switch the Cube off with its power switch (O), wait ten seconds, switch it on (I).' -ForegroundColor Cyan
  Write-Host '   Watch the numbered lines below. A line with STOP ends the test. After 25 minutes the PC closes itself to the Cube.'
  $null = Ask-Owner '   Press Enter to end the test'
  return 0
}

# The Cube goes home first, then the hotspot becomes what it was.
function Restore-Hotspot([string]$Way, [bool]$WasOn, [bool]$Moved) {
  if ($Way) { Write-Host '' }
  if ($Way -eq '1') {
    # It must go off for a moment even if it was on before, or the Cube stays with this PC.
    if ((Get-Hotspot).state -ne 'Off') { $null = Set-Hotspot $false }
    Write-Host 'C. Put the Cube back.' -ForegroundColor Cyan
    Write-Host '   Switch the Cube off (O), wait ten seconds, switch it on (I). It joins your home Wi-Fi by itself.'
    Write-Host '   Check that the Yeedi app shows it online. Then give the hotspot its own name again.'
    if ($WasOn) { $null = Ask-Owner '   Press Enter when both are done. The hotspot was on before, so it goes on again' }
  } elseif ($Way -eq '2') {
    if ((Get-Hotspot).state -ne 'On') { $null = Set-Hotspot $true }
    Write-Host 'C. Put the Cube back.' -ForegroundColor Cyan
    if ($Moved) { Write-Host '   Switch the Cube off (O), wait ten seconds, switch it on (I). It finds Yeedi through the hotspot.' }
    Write-Host '   In the Yeedi app, change its Wi-Fi back to your home Wi-Fi and check that it shows online.'
    Show-Buttons
    $null = Ask-Owner '   Press Enter when the Cube is back on your home Wi-Fi'
  }
  if (((Get-Hotspot).state -eq 'On') -ne $WasOn) { $null = Set-Hotspot $WasOn }
}

# Ends the server of that test and no other program. Answers with what is still open.
function Stop-Server([string]$Server) {
  $next = 'Restart Windows (Restart, not Shut down).'
  try {
    if ($Server) {
      foreach ($p in @(Get-Server $Server)) { try { $p.Kill(); $null = $p.WaitForExit(10000) } catch { } }
      if (@(Get-Server $Server).Count) { return "The local server of the test is still running. $next" }
    }
    if (-not (Wait-For { -not @(Get-ServerPorts).Count } 5)) { return "Node.js still listens on the hotspot of this PC (port $(@(Get-ServerPorts | Sort-Object -Unique) -join ', ')). $next" }
  } catch { return "Windows did not show whether the local server has ended. $next" }
}
# Looks at this PC itself, whatever the helper said. Answers with what is not as before. The hotspot comes later.
function Get-Differences($Before) {
  Stop-Server "$($Before.server)"
  try { if (@(Get-Rules).Count) { 'A firewall rule of Sweep is still there.' } } catch { 'Windows did not show its firewall rules.' }
  try {
    $now = Get-HostsState
    if ($now.ours) { 'The hosts file still has lines of Sweep.' }
    elseif (@(Compare-Object @("$($Before.names)" -split '\|') @("$($now.names)" -split '\|') | Where-Object { $_.InputObject -and $_.SideIndicator -eq '=>' }).Count) {
      "The hosts file has lines for names of Yeedi (ecouser.net) $(if ($Before) { 'that were not there before' } else { 'and no note says who wrote them' }). They can keep the Cube and its app away from Yeedi. If you did not write them, open Notepad as administrator, open $(Join-Path ([Environment]::SystemDirectory) 'drivers\etc\hosts'), take them out and save."
    }
    elseif ($Before -and $now.hash -ne $Before.hosts) { "$foreign. No line of Sweep is in it, so another program or person changed it." }
  } catch { 'The hosts file could not be read.' }
}
$foreign = 'The hosts file or its permissions are not the same as before'
function Get-HotspotDifference($Before) {
  $want = if ($Before.hotspotOn) { 'On' } else { 'Off' }
  try { $good = Wait-For { (Get-Hotspot).state -eq $want } 10 } catch { $good = $false }
  if (-not $good) { "The hotspot was $($want.ToLowerInvariant()) before. Turn it $($want.ToLowerInvariant()) in Settings > Network & internet > Mobile hotspot." }
}
function Get-HelperProblem($Code, [string]$Id) {
  if ($null -eq $Code) { return 'The helper with administrator rights is still at work. It ends by itself 25 minutes after its start.' }
  if ($Code -in 0, 2, 4) { return }  # it left nothing behind. Get-Differences looks at that itself.
  $said = @((Get-HelperStatus $Id).text | Where-Object { $_ })
  if ($Code -eq 3 -and $said.Count) { return $said }
  return "The helper with administrator rights ended without a result ($Code). Windows repeats the cleanup by itself at the next start."
}
function Show-Pending([string[]]$Problems, [string]$Way) {
  Write-Host ''
  Say 'Recovery pending.'
  foreach ($p in $Problems) { Write-Host "  - $p" }
  Write-Host "  Next: do what is said above, if anything. Wait one minute, then run: $again"
  if ($Way) { Write-Host '  Leave the Cube and its Wi-Fi as they are until then. When this PC is clean, that line tells you how to put the Cube back.' }
}
# While lines or rules of Sweep may be left, the Cube must not go through this PC to Yeedi, and nobody is asked to try.
# With way 1 the hotspot goes off, so that the Cube can only find the home Wi-Fi. With way 2 it is needed later.
function Stop-Pending([string[]]$Problems, $Before) {
  Show-Pending $Problems $Before.way
  if ($Before.way -eq '1') { try { if ((Get-Hotspot).state -ne 'Off') { $null = Set-Hotspot $false } } catch { } }
}

function Complete-Test($t) {
  if ($t.sweep) { try { if (-not $t.sweep.HasExited) { $t.sweep.Kill() } } catch { } }  # looked at below
  Remove-Item Env:SWEEP_LOCAL_DNS -ErrorAction SilentlyContinue
  if (-not $t.before) { return $true }  # nothing was changed
  $problems = @()
  if ($t.admin) {
    if ((Test-Ended $t.admin) -and $t.sweep) { Write-Host '  The helper had already ended, for example after 25 minutes.' }
    Write-Host '  Taking the firewall rules back...'
    Send-Stop $t.run
    $code = Wait-Admin $t.admin 90
    if ($null -ne $code) { Clear-Stop $t.run }
    if ($code -eq 2) { Say 'Another Sweep test is running on this PC. This one changed nothing there.' }
    if ($code -eq 4) { Say 'The helper could not make its changes. It says that it took back what it had begun.' }
    $problems += @(Get-HelperProblem $code $t.run)
  }
  $problems += @(Get-Differences $t.before)
  if ($problems.Count) { Stop-Pending $problems $t.before; return $false }
  try { Restore-Hotspot $t.before.way $t.before.hotspotOn ([bool]$t.sweep) } catch { }  # compared below
  $problems = @(Get-HotspotDifference $t.before)
  if ($problems.Count) { Show-Pending $problems; return $false }
  Remove-Note
  Write-Host ''
  Write-Host 'Everything is as before.' -ForegroundColor Green
  Write-Host '  Checked: the local server has ended, no firewall rule of Sweep, the hosts file is the same byte for byte, the hotspot is as it was.'
  return $true
}

function Invoke-Test {
  $t = @{ run = [Guid]::NewGuid().ToString('N'); before = $null; admin = $null; sweep = $null }
  $result = 1; $clean = $false
  try { $result = @(Invoke-Steps $t)[-1] } finally { $clean = @(Complete-Test $t)[-1] }
  if (-not $clean) { return 1 }
  return $result
}

function Invoke-Restore {
  $note = Read-Note; $id = [Guid]::NewGuid().ToString('N')
  Write-Host 'Windows asks for permission to look for changes of an earlier test and to take them back.'
  try { $admin = Start-Admin @('-Restore', '-Run', $id) } catch { Show-Pending @('Windows did not get your permission. Nothing was changed.'); return 1 }
  $code = Wait-Admin $admin 180
  if ($code -eq 2) { Show-Pending @('A Sweep test is still running. Close its window.'); return 1 }
  $problems = @(Get-HelperProblem $code $id)
  if ($code -eq 4) { $problems += 'The helper did not get administrator rights.' }
  $before = if ($note -and -not $note.damaged) { $note } else { $null }
  $changed = @(Get-Differences $before)
  # With the helper's proof that the lines of Sweep are out, somebody else's change is not ours to undo.
  $kept = @($changed | Where-Object { $_ -like "$foreign.*" })
  $problems += @($changed | Where-Object { $kept -notcontains $_ })
  if ($problems.Count) { Stop-Pending $problems $before; return 1 }
  if ($before) {
    try { Restore-Hotspot $before.way $before.hotspotOn $true } catch { }
    $problems = @(Get-HotspotDifference $before)
    if ($problems.Count) { Show-Pending $problems; return 1 }
  }
  Remove-Note
  Write-Host ''
  if ($before -and -not $kept.Count) { Write-Host 'Everything is as before.' -ForegroundColor Green; return 0 }
  Write-Host 'No firewall rule and no hosts line of Sweep is left on this PC.' -ForegroundColor Green
  if ($kept.Count) { Write-Host "  $($kept[0]) That change was kept." }
  if (-not $before) { Write-Host '  There is no note of an unfinished test, so the hotspot was not compared. Look at it in Settings.' }
  return 0
}

function Invoke-Alone([scriptblock]$Do) {
  if (-not (Enter-Alone)) { Say 'Another window of Sweep is at work on this PC. This one changed nothing. Finish or close the other one first.'; return 1 }
  try { & $Do } finally { Exit-Alone }
}

if ($Library) { return }
if ($env:OS -ne 'Windows_NT') { Write-Host 'This check is for Windows.'; exit 1 }
# PowerShell 7 cannot talk to the hotspot. Windows PowerShell 5.1 is part of Windows.
if ($PSVersionTable.PSVersion.Major -gt 5) {
  $again = @('-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $PSCommandPath)
  foreach ($k in $PSBoundParameters.Keys) { $again += "-$k" }
  & powershell.exe @again; exit $LASTEXITCODE
}
Write-Host ''
Write-Host 'Sweep without Yeedi''s cloud' -ForegroundColor Cyan
$result = @(Invoke-Alone { if ($Restore) { Invoke-Restore } elseif ($Run) { Invoke-Test } else { Invoke-Check } })
exit $result[-1]
