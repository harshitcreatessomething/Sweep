# Sweep Local: offline Windows check. Works only inside its own folder.
# It never contacts a robot, a Yeedi account, the router, DNS or a broker on the network.
# Works in Windows PowerShell 5.1 and PowerShell 7.
param(
  [string]$Lab = $PSScriptRoot,
  # The branch under review first, then the merged version, so the demo at the end shows the merged one.
  [string[]]$Refs = @('origin/claude/bumper-local-validation', 'bbad14a198b390a95abcc9e898e74a2aaa6ba1b4'),
  [switch]$NoWait
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$bumperRev = '2d5c174d6c0d2179212896370de3afaf8dcb6f8d'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$out = Join-Path $Lab "results/$stamp"
$work = Join-Path $Lab "work/$stamp"
New-Item -ItemType Directory -Force -Path $out, $work | Out-Null
$steps = New-Object System.Collections.ArrayList
$script:failed = $false

# Runs one program with its output in log files. Native error text must not stop the script.
function Step([string]$Name, [string]$Exe, [string[]]$Arguments, [string]$Dir = $work, [int]$Seconds = 600) {
  $log = Join-Path $out ("{0:d2}-{1}.log" -f ($steps.Count + 1), ($Name -replace '[^A-Za-z0-9]+', '-'))
  Write-Host ("  {0} ... " -f $Name) -NoNewline
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $code = -1
  try {
    $quoted = $Arguments | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }
    $p = Start-Process -FilePath $Exe -ArgumentList $quoted -WorkingDirectory $Dir -NoNewWindow -PassThru `
      -RedirectStandardOutput $log -RedirectStandardError "$log.err"
    $null = $p.Handle
    if (-not $p.WaitForExit($Seconds * 1000)) { $p.Kill(); throw "stopped after $Seconds seconds" }
    $p.WaitForExit()
    $code = $p.ExitCode
  } catch { Add-Content -Path "$log.err" -Value ('SCRIPT: ' + $_.Exception.Message) }
  $watch.Stop()
  $null = $steps.Add([ordered]@{ name = $Name; exit = $code; seconds = [math]::Round($watch.Elapsed.TotalSeconds, 1); log = (Split-Path $log -Leaf) })
  if ($code -eq 0) { Write-Host 'ok' -ForegroundColor Green } else { Write-Host "exit $code" -ForegroundColor Yellow; $script:failed = $true }
}

# Short program answers for the inventory. A missing program is an answer, not a failure.
function Ask([string]$Exe, [string[]]$Arguments, [int]$Seconds = 20) {
  # Docker Desktop ships a Linux script named docker beside docker.exe, so prefer the .exe.
  $cmd = Get-Command "$Exe.exe", $Exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $cmd) { return 'not found' }
  $a = [IO.Path]::GetTempFileName(); $b = [IO.Path]::GetTempFileName()
  try {
    $p = Start-Process -FilePath $cmd.Source -ArgumentList $Arguments -NoNewWindow -PassThru -RedirectStandardOutput $a -RedirectStandardError $b
    $null = $p.Handle
    if (-not $p.WaitForExit($Seconds * 1000)) { $p.Kill(); return 'no answer' }
    $p.WaitForExit()
    # wsl.exe writes UTF-16, which leaves NUL characters behind.
    $text = ((Get-Content -Raw $a) + '') -replace "`0", ''
    if ($p.ExitCode -ne 0) { return "exit $($p.ExitCode)" }
    return $text.Trim()
  } catch { return 'could not run' } finally { Remove-Item $a, $b -ErrorAction SilentlyContinue }
}

Write-Host ''
Write-Host 'Sweep Local - offline Windows check' -ForegroundColor Cyan
Write-Host 'No robot, account, router or network setting is touched.'
Write-Host ''
Write-Host '1. What is installed'
$inv = [ordered]@{}
$inv.when = (Get-Date).ToString('s')
$inv.windows = [Environment]::OSVersion.Version.ToString()
$inv.powershell = $PSVersionTable.PSVersion.ToString()
$inv.node = Ask 'node' @('--version')
$inv.git = Ask 'git' @('--version')
$inv.docker = Ask 'docker' @('--version')
$inv.compose = Ask 'docker' @('compose', 'version', '--short')
$engine = Ask 'docker' @('info', '--format', '{{.ServerVersion}}')
$running = $engine -match '^\d'
$inv.dockerEngine = if ($running) { "running $engine" } else { 'not running' }
$inv.wsl = ((Ask 'wsl' @('--version')) -split "`r?`n")[0]
$distros = Ask 'wsl' @('--list', '--quiet')
$inv.wslDistributions = if ($distros -match '^(not found|no answer|could not run|exit )') { $distros } else { @($distros -split "`r?`n" | Where-Object { $_.Trim() }).Count }
if ($running) {
  # Counts and broker matches only. Names of other projects are not written down.
  $names = @((Ask 'docker' @('ps', '-a', '--format', '{{.Image}}|{{.Names}}|{{.State}}')) -split "`r?`n" | Where-Object { $_ })
  $inv.containers = $names.Count
  $inv.containersRunning = @($names | Where-Object { $_ -match '\|running$' }).Count
  $inv.brokerContainers = @($names | Where-Object { $_ -match '(?i)bumper|mosquitto|emqx|hivemq|amqtt|vernemq' })
  $images = (Ask 'docker' @('images', '--format', '{{.Repository}}')) -split "`r?`n"
  $inv.brokerImages = @($images | Where-Object { $_ -match '(?i)bumper|mosquitto|emqx|hivemq|vernemq' } | Sort-Object -Unique)
}
$ports = [ordered]@{}
foreach ($port in 443, 1883, 5223, 8007, 8883) {
  $hit = @()
  try { $hit = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) } catch { $ports["$port"] = 'could not check'; continue }
  $ports["$port"] = if ($hit.Count) {
    $who = (Get-Process -Id $hit[0].OwningProcess -ErrorAction SilentlyContinue).ProcessName
    $scope = if (@($hit | Where-Object { $_.LocalAddress -notin '127.0.0.1', '::1' }).Count) { 'reachable beyond this PC' } else { 'this PC only' }
    "in use by $who, $scope"
  } else { 'free' }
}
$inv.ports = $ports
$inv.brokerProcesses = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '(?i)mosquitto|bumper|emqx' } | ForEach-Object ProcessName | Sort-Object -Unique)
$inv | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 (Join-Path $out 'inventory.json')

Write-Host '2. Source code'
$git = (Get-Command git -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $git) { Write-Host 'Git is missing. Stopping.' -ForegroundColor Red; exit 1 }
Step 'clone Sweep' $git @('clone', '--quiet', 'https://github.com/harshitcreatessomething/Sweep.git', 'Sweep')
Step 'clone Bumper' $git @('-c', 'core.autocrlf=false', 'clone', '--quiet', '--no-checkout', '-c', 'core.autocrlf=false', 'https://github.com/MVladislav/bumper.git', 'Bumper')
Step 'pin Bumper' $git @('-C', 'Bumper', 'checkout', '--quiet', '--detach', $bumperRev)
if ($script:failed -or (& $git -C (Join-Path $work 'Bumper') rev-parse HEAD) -ne $bumperRev) { Write-Host 'Source checkout failed. Stopping.' -ForegroundColor Red; exit 1 }

Write-Host '3. Node 24'
$node = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
$npm = (Get-Command npm.cmd, npm -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $node -or -not $npm) { Write-Host 'Node.js is missing. Stopping.' -ForegroundColor Red; exit 1 }
if ($inv.node -notmatch '^v24\.') {
  # The installed Node stays as it is. Node 24 goes into this folder only.
  $private = Join-Path $Lab 'node24'
  New-Item -ItemType Directory -Force -Path $private | Out-Null
  $node = Join-Path $private 'node_modules/node-win-x64/bin/node.exe'
  if (-not (Test-Path $node)) { Step 'private Node 24' $npm @('install', '--prefix', $private, '--ignore-scripts', '--no-audit', '--no-fund', 'node-win-x64@24') $private }
  if (-not (Test-Path $node)) { Write-Host 'Node 24 is not available. Stopping.' -ForegroundColor Red; exit 1 }
}
$env:PATH = (Split-Path $node) + [IO.Path]::PathSeparator + $env:PATH
$used = (& $node --version)
Write-Host "  using $used"
if ($used -notmatch '^v24\.') { Write-Host 'Node 24 is not available. Stopping.' -ForegroundColor Red; exit 1 }

# Tests see an empty per-user folder, so the installed Sweep, its sign-in and its maps stay out of reach.
$realLocal = $env:LOCALAPPDATA
foreach ($name in @(Get-ChildItem Env: | Where-Object { $_.Name -like 'SWEEP_*' } | ForEach-Object Name)) { Remove-Item "Env:$name" }
$setup = @($steps)
$runs = New-Object System.Collections.ArrayList
$sweep = Join-Path $work 'Sweep'
$number = 3
foreach ($ref in $Refs) {
  $number++
  Write-Host "$number. Tests at $ref"
  $first = $steps.Count
  Step 'checkout' $git @('-C', $sweep, 'checkout', '--quiet', '--detach', $ref)
  $sha = (& $git -C $sweep rev-parse HEAD)
  Step 'npm ci' $npm @('ci', '--ignore-scripts', '--no-audit', '--no-fund') $sweep
  $env:LOCALAPPDATA = Join-Path $work 'localappdata'
  New-Item -ItemType Directory -Force -Path $env:LOCALAPPDATA | Out-Null
  try {
    Step 'local test' $npm @('run', 'local:test') $sweep
    Step 'Bumper source check' $node @('local-check.cjs', '../Bumper') $sweep
    Step 'npm test' $npm @('test') $sweep 900
  } finally { $env:LOCALAPPDATA = $realLocal }
  $null = $runs.Add([ordered]@{ ref = $ref; commit = $sha; steps = @($steps | Select-Object -Skip $first) })
}

# Real Bumper with a made-up robot, on this PC only. Skipped unless Docker is already running.
$number++
$sim = [ordered]@{ kind = 'SIMULATED robot, real Bumper in Docker'; ran = $false }
$labFiles = Join-Path $Lab 'lab-files'
if (-not $running) { $sim.reason = 'Docker is not running' }
elseif ($ports['8883'] -ne 'free') { $sim.reason = 'port 8883 is in use' }
else {
  Write-Host "$number. Simulated robot through Bumper in Docker (first time takes a few minutes)"
  Step 'checkout lab' $git @('-C', $sweep, 'checkout', '--quiet', '--detach', $Refs[0])
  Copy-Item -Recurse -Force (Join-Path $sweep 'local-lab') $labFiles
  $docker = (Get-Command 'docker.exe', 'docker' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  $compose = @('compose', '-f', (Join-Path $labFiles 'compose.yaml'))
  $ca = Join-Path $work 'ca.crt'
  $env:BUMPER_DIR = Join-Path $work 'Bumper'
  try {
    Step 'Bumper build and start' $docker ($compose + @('up', '--build', '--detach', '--wait', '--wait-timeout', '120')) $labFiles 1500
    if ($steps[$steps.Count - 1].exit -eq 0) {
      $sim.ran = $true
      Step 'copy public CA' $docker ($compose + @('cp', 'bumper:/bumper/certs/ca.crt', $ca)) $labFiles
      $listen = @(Get-NetTCPConnection -State Listen -LocalPort 8883 -ErrorAction SilentlyContinue)
      $sim.loopbackOnly = $listen.Count -gt 0 -and -not @($listen | Where-Object { $_.LocalAddress -notin '127.0.0.1', '::1' }).Count
      $sim.otherPortsPublished = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 443, 1883, 5223, 8007 -and $ports["$($_.LocalPort)"] -eq 'free' }).Count
      # An answer from a public address would mean that the container still has internet access.
      $sim.containerInternet = if ((Ask 'docker' ($compose + @('exec', '-T', 'bumper', 'wget', '-q', '-T', '5', '-O', '/dev/null', 'http://1.1.1.1'))) -match '^exit') { 'blocked' } else { 'reachable' }
      $env:SWEEP_LOCAL_APPROVED = 'simulated'; $env:SWEEP_LOCAL_DID = 'SIMULATED0001'; $env:SWEEP_LOCAL_RESOURCE = 'simres'
      $env:SWEEP_LOCAL_USER = 'sim'; $env:SWEEP_LOCAL_PASSWORD = [guid]::NewGuid().ToString('N')
      $env:SWEEP_LOCAL_CA = $ca; $env:SWEEP_LOCAL_NAME = 'localhost'
      Step 'listen without a robot' $node @('local-listen.cjs') $sweep 200
      $env:SIM_CA = $ca; $env:SIM_SECONDS = '110'; $env:SIM_MOVE = '1'; $env:SWEEP_DIR = $sweep
      $robotLog = Join-Path $out 'simulated-robot.log'
      $robot = Start-Process -FilePath $node -ArgumentList 'fake-robot.cjs' -WorkingDirectory $labFiles -NoNewWindow -PassThru -RedirectStandardOutput $robotLog -RedirectStandardError "$robotLog.err"
      $null = $robot.Handle
      Step 'listen to the simulated robot' $node @('local-listen.cjs') $sweep 200
      if (-not $robot.WaitForExit(60000)) { $robot.Kill() }
      Step 'Bumper log' $docker ($compose + @('logs', '--no-color', '--tail', '200')) $labFiles
    }
  } finally {
    Step 'Bumper stop and clean up' $docker ($compose + @('down', '--volumes')) $labFiles
    foreach ($name in @(Get-ChildItem Env: | Where-Object { $_.Name -like 'SWEEP_*' -or $_.Name -like 'SIM_*' -or $_.Name -eq 'BUMPER_DIR' } | ForEach-Object Name)) { Remove-Item "Env:$name" }
    & $git -C $sweep checkout --quiet --detach $Refs[$Refs.Count - 1]
  }
}
if (-not $sim.ran) { Write-Host "$number. Simulated Bumper skipped: $($sim.reason)" }
$summary = [ordered]@{ kind = 'offline Windows check, no robot'; node = $used; bumper = $bumperRev; setup = $setup; runs = $runs; simulation = $sim; steps = $steps; allPassed = -not $script:failed }
$summary | ConvertTo-Json -Depth 7 | Set-Content -Encoding UTF8 (Join-Path $out 'summary.json')
Set-Content -Encoding ASCII -Path (Join-Path $Lab 'results/latest.txt') -Value $stamp
Write-Host ''
if ($script:failed) { Write-Host 'Finished. Some steps failed, see the results folder.' -ForegroundColor Yellow } else { Write-Host 'Finished. Everything passed.' -ForegroundColor Green }

Write-Host ''
Write-Host "$($number + 1). Demo dashboard with made-up data"
$linkFile = Join-Path $Lab 'results/demo-link.txt'
$demoLog = Join-Path $out 'demo.log'
$demo = Start-Process -FilePath $node -ArgumentList 'local-dashboard.cjs', '--demo' -WorkingDirectory $sweep -NoNewWindow -PassThru -RedirectStandardOutput $demoLog -RedirectStandardError "$demoLog.err"
try {
  $link = $null
  foreach ($i in 1..40) {
    Start-Sleep -Milliseconds 250
    $link = [regex]::Match(((Get-Content -Raw $demoLog -ErrorAction SilentlyContinue) + ''), 'http://127\.0\.0\.1:\d+/#[a-f0-9]{64}').Value
    if ($link) { break }
  }
  if ($link) {
    Set-Content -Encoding ASCII -Path $linkFile -Value $link
    if (-not $NoWait) { Start-Process $link }
    Write-Host '  open in your browser. It works on this PC only.' -ForegroundColor Green
  } else { Write-Host '  did not start, see demo.log.err' -ForegroundColor Yellow }
  Write-Host ''
  Write-Host 'Go back to Claude and say "done". Leave this window open until Claude has looked.' -ForegroundColor Cyan
  if (-not $NoWait) { $null = Read-Host 'Press Enter to stop the demo' }
} finally {
  if (-not $demo.HasExited) { $demo.Kill() }
  Remove-Item $linkFile, $demoLog -ErrorAction SilentlyContinue
}
