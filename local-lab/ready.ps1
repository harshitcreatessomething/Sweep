# Is this PC ready to be the server of the Cube, without Yeedi's cloud?
#   powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1          checks, then puts everything back
#   powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Run     the ten-minute test, see docs\LOCAL-TEN-MINUTES.md
#   powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Restore only after a crash: removes what -Run had to add
# The check needs no administrator. -Run asks once, because Windows blocks incoming connections otherwise.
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
$group = 'SweepLocalTest'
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
function Get-Rules { @(Get-NetFirewallRule -Group $group -ErrorAction SilentlyContinue) }
function Test-Blocked {
  $rules = @(Get-NetFirewallApplicationFilter -Program $script:node -ErrorAction SilentlyContinue | Get-NetFirewallRule -ErrorAction SilentlyContinue)
  return [bool]@($rules | Where-Object { "$($_.Direction)" -eq 'Inbound' -and "$($_.Action)" -eq 'Block' -and "$($_.Enabled)" -eq 'True' }).Count
}
function Start-Admin([string[]]$Extra) {
  $list = @('-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', ('"' + (Join-Path $PSScriptRoot 'ready-admin.ps1') + '"')) + $Extra
  Start-Process -FilePath powershell.exe -Verb RunAs -WindowStyle Minimized -ArgumentList $list -PassThru
}
function Get-Answer([string]$Name) { @(Resolve-DnsName -Name $Name -Server $address -Type A -DnsOnly -QuickTimeout -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress } | ForEach-Object { $_.IPAddress }) }
function Start-Sweep([string[]]$Arguments) { Start-Process -FilePath $script:node -ArgumentList $Arguments -WorkingDirectory $app -NoNewWindow -PassThru }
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
  Note 'The test will ask once for administrator, for a firewall rule that only the hotspot can use and that is removed at the end.'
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
    if ($mine) { if (Set-Hotspot $false) { Write-Host '  The hotspot is off again.' } else { Write-Host '  Turn the hotspot off in Settings.' -ForegroundColor Yellow } }
  }
  return (Show-Result)
}

function Invoke-Test {
  $mine = $false; $way = ''; $admin = $null; $sweep = $null
  try {
    Test-Software
    $spot = Test-Wifi
    if ($spot -and $spot.state -ne 'On' -and -not $script:missing.Count) {
      $mine = $true
      if (-not (Set-Hotspot $true)) { Missing 'Windows could not turn the hotspot on.' }
    }
    if (-not $script:missing.Count) { Test-Ports }
    if ($script:missing.Count) { return (Show-Result) }
    Write-Host ''
    Write-Host 'A. How does the Cube get onto the hotspot?' -ForegroundColor Cyan
    Write-Host '   1  The hotspot has the same name and password as your home Wi-Fi. Nothing in the Cube changes.'
    Write-Host '      Other devices near this PC may join it by mistake and have no internet until the test ends.'
    Write-Host '   2  You change the Wi-Fi of the Cube in the Yeedi app. That needs a SHORT press on its reset button.'
    Write-Host '      Never hold that button. Holding it can erase the Cube, and it could not be set up without Yeedi.'
    $way = "$(Ask-Owner '   Type 1 or 2, or q to stop')".Trim()
    if ($way -notin '1', '2') { $way = ''; Write-Host 'Stopped. Nothing was changed.'; return 2 }
    if ($way -eq '2') {
      Write-Host '   Change the Wi-Fi now. Yeedi still works normally through the hotspot.'
      if ((Ask-Owner '   Press Enter when the Yeedi app shows the Cube online again, or type q to stop') -match '^[qQ]') { return 2 }
    }
    $extra = @('-ParentId', "$PID", '-Node', ('"' + $script:node + '"'))
    if (-not $script:nameService) { $extra += '-Hosts' }
    try { $admin = Start-Admin $extra } catch { Write-Host 'Not allowed. Nothing was changed.' -ForegroundColor Yellow; return 2 }
    if (-not (Wait-For { (Get-Rules).Count -ge 2 } 30)) { Write-Host 'The firewall rule did not appear. Stopping.' -ForegroundColor Yellow; return 1 }
    if ($script:nameService) { $env:SWEEP_LOCAL_DNS = 'on' }
    else {
      $env:SWEEP_LOCAL_DNS = 'off'
      # Do not trouble the Cube if the hotspot does not use the hosts file.
      if (-not (Wait-For { $a = @(Get-Answer 'mq-ww.ecouser.net'); $a.Count -eq 1 -and $a[0] -eq $address } 10)) { Write-Host 'STOP. The hotspot does not use the hosts file. There is no way to lead the Cube to this PC.' -ForegroundColor Yellow; return 1 }
    }
    $arguments = @('server.cjs', '--local')
    if (-not $Commands) { $arguments += '--inspect-robot' }
    $sweep = Start-Sweep $arguments
    Write-Host ''
    Write-Host 'B. Next to this PC, switch the Cube off with its power switch, wait ten seconds, switch it on.' -ForegroundColor Cyan
    Write-Host '   Watch the numbered lines below. A line with STOP ends the test.'
    $null = Ask-Owner '   Press Enter to end the test'
    return 0
  } finally {
    if ($sweep -and -not $sweep.HasExited) { $sweep.Kill() }
    Remove-Item Env:SWEEP_LOCAL_DNS -ErrorAction SilentlyContinue
    if ($admin) {
      # The helper removes the rule by itself when this window goes away. Ask it to do so now.
      Set-Content -Path (Join-Path $PSScriptRoot 'ready-stop.tmp') -Value 'stop'
      if (Wait-For { -not (Get-Rules).Count } 20) { Write-Host '  The firewall rule is gone.' } else { Write-Host '  Close this window. The firewall rule is removed then.' -ForegroundColor Yellow }
      Remove-Item (Join-Path $PSScriptRoot 'ready-stop.tmp') -ErrorAction SilentlyContinue
    }
    if ($way -eq '1') {
      # It must go off even if it was on before, or the Cube stays with this PC.
      $mine = $false
      if (Set-Hotspot $false) { Write-Host '  The hotspot is off.' } else { Write-Host '  Turn the hotspot off in Settings.' -ForegroundColor Yellow }
      Write-Host ''
      Write-Host 'C. Put the Cube back.' -ForegroundColor Cyan
      Write-Host '   Switch the Cube off, wait ten seconds, switch it on. It joins your home Wi-Fi by itself.'
      Write-Host '   Check that the Yeedi app shows it online. Then give the hotspot its own name again.'
    } elseif ($way -eq '2') {
      Write-Host ''
      Write-Host 'C. Put the Cube back.' -ForegroundColor Cyan
      if ($sweep) { Write-Host '   Switch the Cube off, wait ten seconds, switch it on. It finds Yeedi through the hotspot.' }
      Write-Host '   In the Yeedi app, change its Wi-Fi back to your home Wi-Fi and check that it shows online.'
      $null = Ask-Owner '   Press Enter when the Cube is back on your home Wi-Fi'
    }
    if ($mine) { if (Set-Hotspot $false) { Write-Host '  The hotspot is off.' } else { Write-Host '  Turn the hotspot off in Settings.' -ForegroundColor Yellow } }
  }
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
if ($Restore) { $null = Start-Admin @('-Restore'); Write-Host 'Windows asks for permission, then the firewall rule and the hosts entries of the test are removed.'; exit 0 }
$result = @(if ($Run) { Invoke-Test } else { Invoke-Check })
exit $result[-1]
