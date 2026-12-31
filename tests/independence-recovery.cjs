// What the Windows helper of the local test promises, read from its source. Never runs PowerShell.
// The behaviour itself is proven on a disposable Windows machine: local-lab/recovery-windows.ps1.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const raw = name => readFileSync(join(__dirname, '..', 'local-lab', name), 'latin1')
const source = name => raw(name).replaceAll('\r\n', '\n')
const admin = source('ready-admin.ps1')
const ready = source('ready.ps1')
const proof = source('recovery-windows.ps1')
const part = (text, start) => {
  const from = text.indexOf(`\nfunction ${start}`)
  assert.notEqual(from, -1, start)
  const to = text.indexOf('\n}\n', from)
  return text.slice(from, to)
}

test('Windows PowerShell 5.1 reads the scripts the same way everywhere', () => {
  for (const name of ['ready-admin.ps1', 'ready.ps1', 'ready-test.ps1', 'recovery-windows.ps1']) assert.doesNotMatch(raw(name), /[^\x00-\x7f]/, name)
})

test('the record and the recovery come before the first change', () => {
  const run = part(admin, 'Start-Run')
  const steps = ["'record.json'", "Step 'record'", 'New-Recovery $folder', "Step 'recovery'", 'Set-Hosts $Run', "Step 'hosts'", 'New-NetFirewallRule', "Write-Status 'ready'"].map(s => run.indexOf(s))
  assert.ok(steps.every((at, i) => at > (steps[i - 1] ?? 0)), String(steps))
  assert.match(part(admin, 'New-Recovery'), /AtStartup[\s\S]+AtLogOn[\s\S]+-Once[\s\S]+'S-1-5-18'/)
  assert.match(admin, /Join-Path \$Folder 'helper\.ps1'/)
})

test('rules live in the store that a restart empties, and only named ones are removed', () => {
  assert.match(admin, /\$rule = @\{ PolicyStore = 'ActiveStore'; Group = "\$group-\$Run"/)
  const removals = admin.match(/^.*Remove-NetFirewallRule.*$/gm)
  assert.equal(removals.length, 1)
  assert.match(removals[0], /\$record\.rules -ccontains \$r\.Name.*-PolicyStore ActiveStore -Name \$r\.Name/)
})

test('the hosts file is only ever swapped as a whole', () => {
  assert.doesNotMatch(admin, /AppendAll|WriteAll|Set-Content|Add-Content|Out-File/)
  assert.doesNotMatch(admin, /Write-Through \$file\b/)
  assert.match(part(admin, 'Set-Hosts'), /Get-Hash \$Expected[\s\S]+Write-Through \$temporary \$New\n\s+Set-Access \$temporary \$Access\n\s+\[IO\.File\]::Replace\(\$temporary, \$file/)
})

test('time limit, owner by start time, one stop flag per run, one run at a time', () => {
  assert.match(admin, /\[int\]\$Seconds = 1500/)
  assert.match(admin, /StartTime\.ToUniversalTime\(\)\.Ticks -ne \$ParentStart/)
  assert.match(admin, /"ready-stop-\$Run\.tmp"/)
  assert.match(admin, /Global\\SweepLocalTest/)
})

test('"Everything is as before." needs the launcher\'s own comparison', () => {
  const end = part(ready, 'Complete-Test')
  assert.match(end, /\$problems \+= @\(Get-Differences \$t\.before\)\n\s+if \(\$problems\.Count\) \{ Show-Pending \$problems; return \$false \}/)
  assert.ok(end.indexOf('Everything is as before.') > end.indexOf('Show-Pending'))
  assert.match(part(ready, 'Get-Differences'), /Get-Rules[\s\S]+Get-HostsState[\s\S]+Get-Hotspot/)
  assert.equal(ready.match(/Everything is as before\./g).length, 2)
})

test('the Windows proof refuses to run on anybody\'s own PC', () => {
  const gate = proof.indexOf("$env:RUNNER_ENVIRONMENT -ne 'github-hosted'")
  assert.ok(gate > 0 && gate < proof.indexOf('New-Item') && gate < proof.indexOf('WriteAll'))
})
