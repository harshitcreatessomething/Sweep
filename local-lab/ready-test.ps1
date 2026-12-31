# Runs the decisions of ready.ps1 with a made-up Windows. Changes nothing. Works in any PowerShell:
#   pwsh -NoProfile -File local-lab/ready-test.ps1
$ErrorActionPreference = 'Stop'
$failed = 0
function Check([string]$Name, [bool]$Good) { if ($Good) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ } }
function Scene([hashtable]$World, [string[]]$Switches, [scriptblock]$Action) {
  $w = @{ version = 'v24.24.0'; test = 0; state = 'Off'; can = $true; band = 'TwoPointFourGigahertz'; ports = '{"mqtt":"free","web":"free","dns":"free","time":"free"}'; blocked = $false; answers = @('y', '', '', ''); admin = $true; names = @('192.168.137.1'); crash = $false }
  foreach ($k in $World.Keys) { $w[$k] = $World[$k] }
  $w.log = New-Object System.Collections.ArrayList; $w.rules = 0; $w.asked = 0
  $options = @{ Library = $true }; foreach ($s in $Switches) { $options[$s] = $true }
  . (Join-Path $PSScriptRoot 'ready.ps1') @options
  function Write-Host { param($Object, $ForegroundColor, [switch]$NoNewline) $null = $w.log.Add("$Object") }
  function Start-Sleep { param($Milliseconds, $Seconds) }
  function Get-NodePath { 'node' }
  function Install-Parts { $true }
  function Invoke-Node([string[]]$Arguments) {
    if ($Arguments[0] -eq '--version') { return @{ code = 0; text = $w.version } }
    if ($Arguments[0] -eq '--test') { return @{ code = $w.test; text = '' } }
    if ($w.crash) { throw 'made up' }
    return @{ code = 0; text = $w.ports }
  }
  function Get-Hotspot { if (-not $w.can) { return @{ state = 'DisabledByHardwareLimitation' } }; @{ state = $w.state; band = $w.band; manager = 'made up'; devices = 0 } }
  function Set-Hotspot([bool]$On) { $w.state = if ($On) { 'On' } else { 'Off' }; $null = $w.log.Add("hotspot $($w.state)"); $true }
  function Test-Address { $w.state -eq 'On' }
  function Get-Rules { if (Test-Path (Join-Path $PSScriptRoot 'ready-stop.tmp')) { $w.rules = 0 }; if ($w.rules) { return @(1, 2) }; return @() }
  function Test-Blocked { $w.blocked }
  function Start-Admin([string[]]$Extra) { if (-not $w.admin) { throw 'declined' }; $w.rules = 2; $null = $w.log.Add('admin ' + ($Extra -join ' ')); 'made up' }
  function Get-Answer([string]$Name) { $w.names }
  function Start-Sweep([string[]]$Arguments) {
    $null = $w.log.Add('sweep ' + ($Arguments -join ' ') + ' dns ' + $env:SWEEP_LOCAL_DNS)
    $p = New-Object psobject -Property @{ HasExited = $false }
    $p | Add-Member -MemberType ScriptMethod -Name Kill -Value { $null = $w.log.Add('sweep ended') }
    $p
  }
  function Ask-Owner([string]$Text) { $a = $w.answers[$w.asked]; $w.asked++; $null = $w.log.Add("ask $Text"); $a }
  $script:missing.Clear(); $w.result = $null
  try { $w.result = @(& $Action)[-1] } catch { $w.error = "$_" }
  $w.text = $w.log -join "`n"
  return $w
}
$check = { Invoke-Check }; $test = { Invoke-Test }
$w = Scene @{} @() $check
Check 'ready, and the hotspot is off again' ($w.result -eq 0 -and $w.state -eq 'Off' -and $w.text -match 'READY\. Nobody knows')
$w = Scene @{ state = 'On' } @() $check
Check 'a hotspot that was on stays on' ($w.result -eq 0 -and $w.state -eq 'On' -and $w.text -cnotmatch 'hotspot O[nf]')
$w = Scene @{ crash = $true } @() $check
Check 'an error still turns the hotspot off' ($w.error -match 'made up' -and $w.state -eq 'Off')
foreach ($case in @(
  @('old Node', @{ version = 'v22.1.0' }, 'Node.js 24'), @('failed safety test', @{ test = 1 }, 'Do not go on'),
  @('no Wi-Fi adapter', @{ can = $false }, 'needs a Wi-Fi adapter'), @('wrong band', @{ band = 'FiveGigahertz' }, '2\.4 GHz'),
  @('port 443 taken', @{ ports = '{"mqtt":"free","web":"EADDRINUSE","dns":"free","time":"free"}' }, 'Port 443'),
  @('port 53 kept by Windows', @{ ports = '{"mqtt":"free","web":"free","dns":"EADDRINUSE","time":"free"}' }, 'Port 53'),
  @('firewall block rule', @{ blocked = $true }, 'blocks Node'), @('no permission for the hotspot', @{ answers = @('n') }, 'needs the hotspot to be on'))) {
  $w = Scene $case[1] @() $check
  Check "not ready: $($case[0])" ($w.result -eq 1 -and $w.text -match "NOT READY[\s\S]*$($case[2])" -and $w.state -eq 'Off')
  $w = Scene $case[1] @('Run') $test
  if ($case[0] -ne 'no permission for the hotspot') { Check "no test either: $($case[0])" ($w.result -eq 1 -and $w.text -notmatch 'admin|sweep server|Yeedi app' -and $w.state -eq 'Off') }
}
$w = Scene @{ answers = @('1', '') } @('Run') $test
Check 'same name: reads only by default, then hotspot off and the Cube goes home' ($w.result -eq 0 -and $w.text -match 'sweep server\.cjs --local --inspect-robot dns on[\s\S]*sweep ended[\s\S]*firewall rule is gone[\s\S]*hotspot Off[\s\S]*C\. Put the Cube back[\s\S]*by itself' -and $w.rules -eq 0)
$w = Scene @{ answers = @('1', ''); state = 'On' } @('Run') $test
Check 'same name: a hotspot that was on goes off as well' ($w.result -eq 0 -and $w.state -eq 'Off')
$w = Scene @{ answers = @('2', '', '', '') } @('Run') $test
Check 'app: the hotspot stays on until the Cube is back' ($w.result -eq 0 -and $w.text -match 'C\. Put the Cube back[\s\S]*Press Enter when the Cube is back[\s\S]*hotspot Off' -and $w.rules -eq 0)
$w = Scene @{ answers = @('1', '') } @('Run', 'Commands') $test
Check 'commands only when asked for' ($w.text -match 'sweep server\.cjs --local dns on')
foreach ($no in 'q', '', '3', 'yes') {
  $w = Scene @{ answers = @($no) } @('Run') $test
  Check "no clear choice changes nothing ($no)" ($w.result -eq 2 -and $w.text -notmatch 'admin|sweep server|C\. Put' -and $w.state -eq 'Off')
}
$w = Scene @{ answers = @('2', 'q', '') } @('Run') $test
Check 'stopping after the Wi-Fi change still says how to put the Cube back' ($w.result -eq 2 -and $w.text -notmatch 'admin' -and $w.text -match 'C\. Put the Cube back' -and $w.state -eq 'Off')
$w = Scene @{ answers = @('1', ''); admin = $false } @('Run') $test
Check 'permission declined' ($w.result -eq 2 -and $w.text -notmatch 'sweep server' -and $w.text -match 'C\. Put' -and $w.state -eq 'Off')
$taken = '{"mqtt":"free","web":"free","dns":"EACCES","time":"EACCES"}'
$w = Scene @{ answers = @('1', ''); ports = $taken } @('Run', 'Hosts') $test
Check 'the hosts file is used and checked first' ($w.result -eq 0 -and $w.text -match 'admin [^\n]*-Hosts' -and $w.text -match 'dns off')
foreach ($bad in @(@(), @('8.8.8.8'), @('192.168.137.1', '8.8.8.8'))) {
  $w = Scene @{ answers = @('1', ''); ports = $taken; names = $bad } @('Run', 'Hosts') $test
  Check "stops when the hotspot ignores the hosts file ($($bad -join ' '))" ($w.result -eq 1 -and $w.text -match 'STOP\. The hotspot does not use' -and $w.text -notmatch 'sweep server' -and $w.rules -eq 0 -and $w.state -eq 'Off')
}
Check 'no leftovers' (-not (Test-Path (Join-Path $PSScriptRoot 'ready-stop.tmp')) -and -not $env:SWEEP_LOCAL_DNS)
if ($failed) { Write-Output "$failed failed"; exit 1 }
Write-Output 'All passed'
