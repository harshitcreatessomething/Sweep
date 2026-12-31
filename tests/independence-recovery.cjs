// Characterize the current helper using synthetic strings and rules only.
// Never execute PowerShell or read any machine configuration. Revisit the
// interrupted cases when cleanup switches to a different recovery protocol.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const source = name => readFileSync(join(__dirname, '..', 'local-lab', name), 'utf8').replaceAll('\r\n', '\n')
const admin = source('ready-admin.ps1')
const ready = source('ready.ps1')
const [, open, end] = admin.match(/\$open = '([^']+)'; \$end = '([^']+)'/)
// Only translate this expression's escaped literals and two regex fragments.
const [, prefix, middle] = admin.match(/Replace\(\$text, '([^']*)' \+ \[regex\]::Escape\(\$open\) \+ '([^']*)' \+ \[regex\]::Escape\(\$end\), ''\)/)
const block = new RegExp(prefix + RegExp.escape(open) + middle + RegExp.escape(end), 'g')
const clean = text => text.replace(block, '')
const prior = '# \xe9\n127.0.0.1 original.invalid\r\n'
const during = '\r\n127.0.0.1 unrelated.invalid\r\n'
const partial = `\r\n${open}\r\n127.0.0.1 test.invalid\r\n`
const complete = partial + end

test('complete hosts cleanup preserves existing bytes and subsequent edits twice', () => {
  assert.match(admin, /GetEncoding\(28591\)/)
  for (const original of ['', prior, prior.trimEnd()]) {
    const result = clean(original + complete + during)
    assert.deepEqual(Buffer.from(result, 'latin1'), Buffer.from(original + during, 'latin1'))
    assert.equal(clean(result), result)
  }
})

test('recovery gap reproduced after an interrupted append with no closing marker', () => {
  assert.match(admin, /AppendAllText\(\$file,/)
  const interrupted = prior + partial
  assert.equal(clean(interrupted), interrupted)
  assert.notEqual(clean(interrupted), prior)
})

test('recovery gap reproduced when a later run spans an unrelated hosts edit', () => {
  assert.match(admin, /\nRemove-All\nif \(\$Restore\)/)
  const beforeRetry = clean(prior + partial + during)
  const result = clean(beforeRetry + complete)
  assert.equal(result, prior)
  assert.notEqual(result, prior + during)
})

test('group cleanup cannot distinguish a previous same-group rule from the current run', () => {
  const [, group] = admin.match(/\$group = '([^']+)'/)
  assert.match(admin, /Get-NetFirewallRule -Group \$group -ErrorAction SilentlyContinue \| Remove-NetFirewallRule/)
  const previous = [{ group, id: 'prior' }, { group: 'other', id: 'keep' }]
  const active = [...previous, { group, id: 'new' }]
  assert.deepEqual(active.filter(rule => rule.group !== group), [previous[1]])
})

test('a zero rule count can precede hosts cleanup, and restore returns on launch', () => {
  assert.match(admin, /Remove-NetFirewallRule[\s\S]+ReadAllBytes[\s\S]+WriteAllBytes/)
  assert.match(ready, /Wait-For \{ -not \(Get-Rules\)\.Count \} 20/)
  assert.match(ready, /if \(\$Restore\) \{ \$null = Start-Admin @\('-Restore'\); Write-Host '[^']*'; exit 0 \}/)
  const betweenSteps = { rules: [], hosts: prior + complete }
  assert.equal(betweenSteps.rules.length, 0)
  assert.notEqual(betweenSteps.hosts, prior)
})
