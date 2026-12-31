# Runs the decisions of ready.ps1 with a made-up Windows. Changes nothing. Works in any PowerShell:
#   pwsh -NoProfile -File local-lab/ready-test.ps1
$ErrorActionPreference = 'Stop'
$failed = 0
function Check([string]$Name, [bool]$Good) { if ($Good) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ } }
function Scene([hashtable]$World, [string[]]$Switches, [scriptblock]$Action) {
  $w = @{ version = 'v24.24.0'; test = 0; state = 'Off'; can = $true; band = 'TwoPointFourGigahertz'; ports = '{"mqtt":"free","web":"free","dns":"free","time":"free"}'; blocked = $false; answers = @('y', '', '', ''); admin = $true; names = @('192.168.137.1'); crash = $false; code = 0; keep = $false; hosts = 'A'; ours = $false; note = $null; stuck = $false; says = @(); early = $false; says_state = 'ready'; names_in = ''; open = @(); dies = $false; survives = $false; other = $false; sticks = $false }
  foreach ($k in $World.Keys) { $w[$k] = $World[$k] }
  $w.log = New-Object System.Collections.ArrayList; $w.rules = @(); $w.asked = 0; $w.run = ''; $w.stop = $false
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
  function Set-Hotspot([bool]$On) { if ($w.sticks -and -not $On) { return $false }; $w.state = if ($On) { 'On' } else { 'Off' }; $null = $w.log.Add("hotspot $($w.state)"); $true }
  function Test-Address { $w.state -eq 'On' }
  function Get-Rules { $w.rules }
  function Get-HostsState { @{ hash = $w.hosts; ours = $w.ours; names = $w.names_in } }
  function Read-Note { $w.note }
  function Save-Note($Note, [bool]$First) { if ($First -and $w.note) { throw 'exists' }; $w.note = $Note.Clone(); $null = $w.log.Add("note $($Note.hotspotOn)") }
  function Remove-Note { $w.note = $null }
  function Send-Stop([string]$Id) { if ($Id -ne $w.run) { throw 'the flag of another run' }; $w.stop = $true }
  function Clear-Stop([string]$Id) { $w.stop = $false }
  function Test-Ended($Admin) { $w.code -in 2, 4 -or $w.early }
  function Get-HelperStatus([string]$Id) { if ($Id -eq $w.run) { @{ state = $w.says_state; text = $w.says } } }
  function Wait-Admin($Admin, [int]$Seconds) {
    if ($w.stuck) { return $null }
    if (-not $w.keep) { $w.rules = @(); $w.ours = $false }
    $null = $w.log.Add("helper ended $($w.code)"); $w.code
  }
  function Test-Blocked { $w.blocked }
  function Start-Admin([string[]]$Extra) { if (-not $w.admin) { throw 'declined' }; $null = $w.log.Add('admin ' + ($Extra -join ' '))
    $w.run = $Extra[[array]::IndexOf($Extra, '-Run') + 1]
    if ($Extra -notcontains '-Restore' -and $w.code -notin 2, 4) { $w.rules = @(1, 2 | ForEach-Object { New-Object psobject -Property @{ Group = "SweepLocalTest-$($w.run)" } }) }
    'made up'
  }
  function Get-Answer([string]$Name) { $w.names }
  function Start-Sweep([string[]]$Arguments) {
    $null = $w.log.Add('sweep ' + ($Arguments -join ' ') + ' dns ' + $env:SWEEP_LOCAL_DNS)
    $p = New-Object psobject -Property @{ Id = 7; HasExited = $w.dies }
    $p | Add-Member -MemberType ScriptMethod -Name Kill -Value { $null = $w.log.Add('sweep ended'); if (-not $w.survives) { $this.HasExited = $true; $w.open = @(); $w.server = $null } }
    $p | Add-Member -MemberType ScriptMethod -Name WaitForExit -Value { param($Time) $this.HasExited }
    if (-not $w.dies) { $w.open = @(443, 8883); $w.server = $p }
    $p
  }
  function Get-ServerId($Process) { '7 8' }
  function Get-Server([string]$Server) { if ($Server -ne '7 8') { throw 'another process' }; if ($w.server) { $w.server } }
  function Get-ServerPorts([int]$Id) { $w.open }
  function Enter-Alone { if ($w.other) { return $false }; $null = $w.log.Add('alone'); $true }
  function Exit-Alone { $null = $w.log.Add('not alone') }
  function Ask-Owner([string]$Text) { $a = $w.answers[$w.asked]; $w.asked++; $null = $w.log.Add("ask $Text"); $a }
  $script:missing.Clear(); $w.result = $null
  try { $w.result = @(& $Action)[-1] } catch { $w.error = "$_" }
  $w.text = $w.log -join "`n"
  return $w
}
$check = { Invoke-Alone { Invoke-Check } }; $test = { Invoke-Alone { Invoke-Test } }; $restore = { Invoke-Alone { Invoke-Restore } }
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
Check 'same name: reads only by default, then hotspot off and the Cube goes home' ($w.result -eq 0 -and $w.text -match 'sweep server\.cjs --local --until \d{13} --inspect-robot dns on[\s\S]*sweep ended[\s\S]*helper ended 0[\s\S]*hotspot Off[\s\S]*C\. Put the Cube back[\s\S]*by itself[\s\S]*Everything is as before\.' -and -not $w.note -and -not $w.rules.Count)
$w = Scene @{ answers = @('1', '', ''); state = 'On' } @('Run') $test
Check 'same name: a hotspot that was on goes off, the Cube goes home, then it goes on again' ($w.result -eq 0 -and $w.state -eq 'On' -and $w.text -match 'admin [^\n]*-HotspotWasOn' -and $w.text -match 'hotspot Off[\s\S]*C\. Put[\s\S]*ask [^\n]*goes on again[\s\S]*hotspot On[\s\S]*Everything is as before\.')
$w = Scene @{ answers = @('2', '', '', ''); state = 'On' } @('Run') $test
Check 'app: a hotspot that was on stays on' ($w.result -eq 0 -and $w.state -eq 'On' -and $w.text -cnotmatch 'hotspot O[nf]' -and $w.text -match 'Everything is as before\.')
$w = Scene @{ answers = @('2', '', '', '') } @('Run') $test
Check 'app: the hotspot stays on until the Cube is back' ($w.result -eq 0 -and $w.text -match 'C\. Put the Cube back[\s\S]*Press Enter when the Cube is back[\s\S]*hotspot Off' -and -not $w.rules.Count)
$w = Scene @{ answers = @('1', '') } @('Run', 'Commands') $test
Check 'commands only when asked for' ($w.text -match 'sweep server\.cjs --local --until \d{13} dns on')
Check 'option 1 is recommended, and option 2 always comes with the 2 seconds and never 5' ($w.text -match '1  Recommended[\s\S]*2  Only if 1 is not possible[\s\S]*SPOT and HOME[^\n]*first tone, after about 2 seconds[\s\S]*NEVER hold them for 5 seconds' -and $w.text -notmatch 'reset button')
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
  Check "stops when the hotspot ignores the hosts file ($($bad -join ' '))" ($w.result -eq 1 -and $w.text -match 'STOP\. The hotspot does not use' -and $w.text -notmatch 'sweep server' -and -not $w.rules.Count -and $w.state -eq 'Off')
}
# The verdict is the launcher's own. It says "as before" only when all of it is.
$bad = 'Recovery pending\.[\s\S]*Next: [^\n]*ready\.ps1 -Restore'
foreach ($case in @(
  @('the helper reports pending', @{ code = 3; keep = $true; says = @('Backup: C:\made\up') }, 'Backup: C:\\made\\up'),
  @('a rule stays although the helper says 0', @{ keep = $true }, 'A firewall rule of Sweep is still there'),
  @('the helper died', @{ code = -1 }, 'ended without a result'),
  @('the helper does not end', @{ stuck = $true }, 'still at work'))) {
  $world = $case[1].Clone(); $world.answers = @('1', '')
  $w = Scene $world @('Run') $test
  Check "recovery pending: $($case[0])" ($w.result -eq 1 -and $w.text -match $bad -and $w.text -match $case[2] -and $w.text -notmatch 'Everything is as before' -and $w.note -and $w.state -eq 'Off')
}
foreach ($case in @(@('the hosts file differs', { $w.hosts = 'B' }, 'another program or person'), @('hosts lines stay', { $w.keep = $true; $w.ours = $true; $w.rules = @() }, 'still has lines of Sweep'), @('the hotspot does not go off', { }, 'The hotspot was off before'))) {
  $change = $case[1]
  $w = Scene @{ answers = @('1', '') } @('Run') {
    function Ask-Owner([string]$Text) { if ($Text -match 'end the test') { . $change }; if ($Text -match 'Type 1') { '1' } }
    if ($case[0] -match 'hotspot') { function Set-Hotspot([bool]$On) { if ($On) { $w.state = 'On' }; $On } }
    Invoke-Test
  }
  Check "recovery pending: $($case[0])" ($w.result -eq 1 -and $w.text -match $bad -and $w.text -match $case[2] -and $w.text -notmatch 'Everything is as before' -and $w.note)
}
# Way 2 leads the Cube to Yeedi through this PC. Not before the PC is clean, and the failure comes first.
$leave = 'Recovery pending\.[\s\S]*Next: [\s\S]*Leave the Cube and its Wi-Fi as they are'
foreach ($case in @(
  @('the helper reports pending', @{ code = 3; keep = $true; ours = $true; says = @('Backup: C:\made\up') }), @('the helper does not end', @{ stuck = $true }),
  @('the server does not end', @{ survives = $true }), @('lines without marks stay', @{ }))) {
  $world = $case[1].Clone(); $world.answers = @('2', '', '', ''); $world.state = 'Off'; $ours = $world.ours; $world.ours = $false
  $w = Scene $world @('Run') {
    function Ask-Owner([string]$Text) { $a = $w.answers[$w.asked]; $w.asked++; $null = $w.log.Add("ask $Text"); if ($Text -match 'end the test') { $w.ours = [bool]$ours; if ($case[0] -match 'lines') { $w.names_in = '192.168.137.1 mq-ww.ecouser.net'; $w.hosts = 'B' } }; $a }
    Invoke-Alone { Invoke-Test }
  }
  Check "app, pending: $($case[0]): the failure, and no question about the Wi-Fi" ($w.result -eq 1 -and $w.text -match $leave -and $w.text -notmatch 'C\. Put the Cube|Press Enter when the Cube|Everything is as before' -and $w.state -eq 'On' -and $w.note)
  # The same with the restore. Once all is clean, it asks.
  $note = $w.note; $world.note = $note; $world.answers = @('', ''); $world.state = 'On'; $world.ours = [bool]$ours
  if ($case[0] -match 'server') { $world.open = @(443) }; if ($case[0] -match 'lines') { $world.names_in = '192.168.137.1 mq-ww.ecouser.net'; $world.hosts = 'B' }
  $w = Scene $world @('Restore') $restore
  Check "  a restore that is pending as well does not ask either" ($w.result -eq 1 -and $w.text -match $leave -and $w.text -notmatch 'C\. Put the Cube|Press Enter when the Cube|is left on this PC' -and $w.state -eq 'On' -and $w.note)
  $w = Scene @{ note = $note; state = 'On'; answers = @('') } @('Restore') $restore
  Check "  a clean one does, before the hotspot goes off" ($w.result -eq 0 -and $w.text -match 'helper ended 0[\s\S]*C\. Put the Cube back[\s\S]*Press Enter when[\s\S]*hotspot Off[\s\S]*Everything is as before\.' -and -not $w.note)
}
$w = Scene @{ answers = @('1', ''); survives = $true } @('Run') $test
Check 'same name, the server does not end: pending, hotspot off, no "as before"' ($w.result -eq 1 -and $w.text -match 'local server of the test is still running' -and $w.text -match $bad -and $w.state -eq 'Off' -and $w.note.server -eq '7 8')
$w = Scene @{ open = @(8883) } @('Restore') $restore
Check 'restore: a port of the server that is still open is pending, also without a note' ($w.result -eq 1 -and $w.text -match 'still listens[^\n]*8883' -and $w.text -match $bad)
$w = Scene @{ names_in = '192.168.137.1 mq-ww.ecouser.net' } @('Restore') $restore
Check 'restore: lines for names of Yeedi without any note are named, never called clean' ($w.result -eq 1 -and $w.text -match 'no note says who wrote them' -and $w.text -notmatch 'is left on this PC')
$w = Scene @{ answers = @('1', ''); names_in = '192.168.137.1 mq-ww.ecouser.net' } @('Run') $test
Check 'lines that were there before the test are no problem' ($w.result -eq 0 -and $w.text -match 'Everything is as before\.')
# Proof of readiness before the Cube is touched.
foreach ($state in 'after rule2', '') {
  $w = Scene @{ answers = @('1', ''); says_state = $state } @('Run') $test
  Check "two rules without the ready message are not enough ($state)" ($w.result -eq 1 -and $w.text -match 'did not say that it is ready' -and $w.text -notmatch 'sweep server|B\. Next to' -and -not $w.rules.Count -and $w.state -eq 'Off')
}
$w = Scene @{ answers = @('1', ''); dies = $true } @('Run') $test
Check 'a server that exits at once ends the test before step B' ($w.result -eq 1 -and $w.text -match 'sweep server[\s\S]*local server did not start' -and $w.text -notmatch 'B\. Next to|end the test' -and $w.text -match 'Everything is as before\.')
$w = Scene @{ answers = @('1', '') } @('Run') { function Get-ServerPorts([int]$Id) { if ($Id) { 443 } }; Invoke-Alone { Invoke-Test } }
Check 'a server without both ports ends the test before step B' ($w.result -eq 1 -and $w.text -match 'local server did not start' -and $w.text -notmatch 'B\. Next to')
# One window at a time, and an honest check.
foreach ($do in $check, $test, $restore) {
  $w = Scene @{ other = $true; note = @{ run = 'x'; hotspotOn = $false; hosts = 'A'; way = '' }; state = 'On' } @() $do
  Check "a second window does nothing ($("$do".Trim()))" ($w.result -eq 1 -and $w.text -match 'Another window of Sweep' -and $w.text -notmatch 'admin|hotspot O|alone|READY' -and $w.note -and $w.state -eq 'On')
}
$w = Scene @{ crash = $true } @() $check
Check 'an error frees the window for the next one' ($w.text -match '^alone[\s\S]*not alone$')
$w = Scene @{ sticks = $true } @() $check
Check 'not READY when the hotspot must be turned off by hand' ($w.result -eq 1 -and $w.text -match 'NOT READY[\s\S]*Turn it off in Settings' -and $w.text -notmatch '(?m)^READY')
$w = Scene @{ answers = @('1', ''); code = 2 } @('Run') $test
Check 'a second test at the same time changes nothing and says so' ($w.result -eq 1 -and $w.text -match 'Another Sweep test is running' -and $w.text -notmatch 'sweep server')
$w = Scene @{ answers = @('1', ''); code = 4 } @('Run') $test
Check 'the helper could not start' ($w.result -eq 1 -and $w.text -match 'could not make its changes[\s\S]*Everything is as before\.' -and $w.text -notmatch 'sweep server')
$old = @{ run = 'x'; hotspotOn = $false; hosts = 'A'; way = '1' }
foreach ($left in @(@{ note = $old }, @{ ours = $true })) {
  $left.answers = @('1', ''); $w = Scene $left @('Run') $test
  Check "no new test before the old one is put back ($($left.Keys -join ' '))" ($w.result -eq 1 -and $w.text -match 'NOT READY[\s\S]*earlier test[\s\S]*-Restore' -and $w.text -cnotmatch 'admin |hotspot O[nf]|note (True|False)')
}
$w = Scene @{ note = $old; state = 'On' } @('Restore') $restore
Check 'restore: hotspot off, all compared' ($w.result -eq 0 -and $w.state -eq 'Off' -and $w.text -match 'admin -Restore -Run [0-9a-f]{32}[\s\S]*helper ended 0[\s\S]*Everything is as before\.' -and -not $w.note)
$w = Scene @{ note = $old; hosts = 'B' } @('Restore') $restore
Check 'restore: somebody else''s hosts change is kept and named' ($w.result -eq 0 -and $w.text -match 'permissions are not the same as before\.[^\n]*another program or person changed it\. That change was kept' -and $w.text -notmatch 'Everything is as before' -and -not $w.note)
$w = Scene @{ note = $old; code = 3; keep = $true; ours = $true; says = @('Backup: C:\made\up') } @('Restore') $restore
Check 'restore: still pending' ($w.result -eq 1 -and $w.text -match $bad -and $w.text -match 'Backup' -and $w.note)
$w = Scene @{ note = $old; admin = $false } @('Restore') $restore
Check 'restore: permission declined' ($w.result -eq 1 -and $w.text -match $bad -and $w.note)
$w = Scene @{ code = 2 } @('Restore') $restore
Check 'restore: not while a test runs' ($w.result -eq 1 -and $w.text -match 'still running')
$w = Scene @{} @('Restore') $restore
Check 'restore with nothing to do says what it did not compare' ($w.result -eq 0 -and $w.text -match 'hotspot was not compared' -and $w.text -notmatch 'Everything is as before')
Check 'no leftovers' (-not (Get-ChildItem $PSScriptRoot -Filter 'ready-stop*.tmp') -and -not $env:SWEEP_LOCAL_DNS)
if ($failed) { Write-Output "$failed failed"; exit 1 }
Write-Output 'All passed'
