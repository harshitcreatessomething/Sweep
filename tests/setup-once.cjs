'use strict'
// node --test tests/setup-once.cjs. All setup attempts stay in memory.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {spawnSync} = require('node:child_process')
const {simulatedCube, SWEEP, APP} = require('../local-lab/setup-cube.cjs')
const {send} = require('../local-lab/setup-once.cjs')

const app = {returnToApp: true}
const inactive = {writerInactive: true}

test('one setup chooses our test name, survives a simulated restart and cannot replay', () => {
  const cube = simulatedCube()
  assert.equal(cube.status().service, APP)
  assert.throws(() => send(cube), /simulated setup session/)
  const attempt = cube.enterSetup()
  assert.equal(cube.status().phase, 'setup')
  assert.equal(send(attempt), 'applied')
  assert.equal(send(attempt, app), 'closed')
  assert.equal(SWEEP, 'cube.sweep.test')
  const expected = {simulated: true, phase: 'online', service: SWEEP, writes: 1}
  assert.deepEqual(cube.status(), expected)
  cube.restart()
  assert.deepEqual(cube.status(), expected)
  assert.equal(cube.recovery(inactive), 'recovery pending')
})

test('wrong password closes the attempt, only an explicit second try can change the profile', () => {
  const cube = simulatedCube()
  const first = cube.enterSetup()
  assert.equal(send(first, {wrongPassword: true}), 'wrong password')
  assert.equal(send(first), 'closed')
  assert.equal(cube.status().writes, 0)
  assert.equal(cube.status().service, null)
  assert.equal(send(cube.enterSetup()), 'applied')
  assert.equal(cube.status().service, SWEEP)
  assert.equal(cube.status().writes, 1)
})

test('connection lost halfway discards the staged profile and blocks a late finish', () => {
  const cube = simulatedCube()
  const interrupted = cube.enterSetup()
  assert.equal(send(interrupted, {loss: 'halfway'}), 'unknown')
  assert.equal(cube.status().phase, 'interrupted')
  assert.equal(cube.recovery(inactive), 'recovery pending')
  const next = cube.enterSetup()
  assert.equal(interrupted.finish(), 'closed')
  assert.equal(interrupted.disconnect(), 'closed')
  assert.equal(cube.status().writes, 0)
  assert.equal(send(next), 'applied')
  assert.equal(cube.status().service, SWEEP)
  assert.equal(cube.status().writes, 1)
})

test('lost final reply looks equally uncertain but the change already happened once', () => {
  const cube = simulatedCube()
  const attempt = cube.enterSetup()
  assert.equal(send(attempt, {loss: 'reply'}), 'unknown')
  assert.equal(send(attempt), 'closed')
  cube.restart()
  assert.equal(cube.status().service, SWEEP)
  assert.equal(cube.status().writes, 1)
  assert.equal(send(cube.enterSetup(), app), 'applied')
  assert.equal(cube.recovery(inactive), 'simulated app online')
})

test('restart or a new setup invalidates old sessions, including staged requests', () => {
  const cube = simulatedCube()
  const old = cube.enterSetup()
  const current = cube.enterSetup()
  assert.equal(send(old), 'closed')
  assert.equal(current.finish(), 'closed')
  assert.equal(current.offerApp(Buffer.alloc(12, 0x51)), 'joining')
  cube.restart()
  assert.equal(current.finish(), 'closed')
  assert.equal(send(current), 'closed')
  assert.equal(cube.status().writes, 0)
})

test('an ignored or refused lb cannot count as reaching Sweep', () => {
  const ignored = simulatedCube({lb: 'ignore'})
  assert.equal(send(ignored.enterSetup()), 'applied')
  assert.equal(ignored.status().service, APP)
  const refused = simulatedCube({lb: 'reject'})
  assert.equal(send(refused.enterSetup()), 'server refused')
  assert.equal(refused.status().writes, 0)
  assert.equal(refused.status().service, null)
  assert.equal(send(refused.enterSetup(), app), 'applied')
  assert.equal(refused.recovery(inactive), 'simulated app online')
})

test('a volatile address can appear to work until restart', () => {
  const cube = simulatedCube({lb: 'volatile'})
  assert.equal(send(cube.enterSetup()), 'applied')
  assert.equal(cube.status().service, SWEEP)
  cube.restart()
  assert.equal(cube.status().service, APP)
  assert.equal(cube.status().writes, 1)
})

test('a saved profile can fail certificate checks, with only explicit app recovery', () => {
  const cube = simulatedCube({trusted: false})
  assert.equal(send(cube.enterSetup()), 'applied')
  cube.restart()
  assert.equal(cube.status().phase, 'certificate refused')
  assert.equal(cube.status().service, null)
  assert.equal(cube.recovery(inactive), 'recovery pending')
  assert.equal(send(cube.enterSetup(), app), 'applied')
  assert.equal(cube.recovery(inactive), 'simulated app online')
})

test('interrupted app recovery preserves the last simulated profile until a new attempt', () => {
  const cube = simulatedCube()
  send(cube.enterSetup())
  assert.equal(send(cube.enterSetup(), {...app, wrongPassword: true}), 'wrong password')
  assert.equal(send(cube.enterSetup(), {...app, loss: 'halfway'}), 'unknown')
  assert.equal(cube.recovery(inactive), 'recovery pending')
  cube.restart()
  assert.equal(cube.status().service, SWEEP)
  assert.equal(send(cube.enterSetup(), {...app, loss: 'reply'}), 'unknown')
  assert.equal(cube.recovery(), 'recovery pending')
  assert.equal(cube.recovery({writerInactive: false}), 'recovery pending')
  assert.equal(cube.recovery(inactive), 'simulated app online')
  cube.restart()
  assert.equal(cube.status().service, APP)
  assert.equal(cube.status().writes, 2)
  cube.enterSetup()
  assert.equal(cube.recovery(inactive), 'recovery pending')
})

test('an unavailable vendor app keeps recovery pending even with the writer off', () => {
  const cube = simulatedCube({appAvailable: false})
  send(cube.enterSetup())
  assert.equal(send(cube.enterSetup(), app), 'applied')
  assert.equal(cube.status().phase, 'app unavailable')
  assert.equal(cube.recovery(inactive), 'recovery pending')
})

test('malformed or unrelated setup messages never change the saved profile', () => {
  const cube = simulatedCube()
  const packet = {td: 'SetApConfig', s: 'Sweep lab', p: Buffer.alloc(12, 0x51), lb: SWEEP}
  for (const bad of [null, {}, {...packet, td: 'other'}, {...packet, lb: 'other.test'},
    {...packet, s: ''}, {...packet, extra: true}]) {
    const attempt = cube.enterSetup()
    assert.equal(attempt.offer(bad), 'invalid request')
    assert.equal(attempt.finish(), 'closed')
  }
  cube.restart()
  assert.equal(cube.status().writes, 0)
  assert.equal(cube.status().service, APP)
})

test('sender refuses external receivers, credentials, host overrides and invalid switches', () => {
  const cube = simulatedCube()
  const session = cube.enterSetup()
  const canary = 'synthetic-private-marker'
  assert.throws(() => send({...session}), /simulated setup session/)
  for (const bad of [{p: canary}, {ssid: canary}, {lb: canary}, {password: canary},
    {loss: canary}, {wrongPassword: canary}, {returnToApp: canary}, null]) {
    assert.throws(() => send(session, bad), e => !e.message.includes(canary))
  }
  assert.equal(cube.status().phase, 'setup')
  assert.equal(cube.status().writes, 0)
})

test('sender clears its disposable password on success, refusal and both kinds of loss', t => {
  const alloc = t.mock.method(Buffer, 'alloc')
  for (const options of [{}, {wrongPassword: true}, {loss: 'halfway'}, {loss: 'reply'}, app]) {
    const cube = simulatedCube()
    send(cube.enterSetup(), options)
    assert.deepEqual(Object.keys(cube.status()).sort(), ['phase', 'service', 'simulated', 'writes'])
  }
  const buffers = alloc.mock.calls.filter(c => c.arguments[0] === 12).map(c => c.result)
  assert.equal(buffers.length, 5)
  assert.ok(buffers.every(b => b.every(byte => byte === 0)))
})

test('demo uses only synthetic data, labels the outcome and refuses all arguments without echo', () => {
  const demo = require.resolve('../local-lab/setup-once.cjs')
  const run = (...args) => spawnSync(process.execPath, [demo, ...args], {encoding: 'utf8'})
  const ok = run()
  assert.equal(ok.status, 0)
  assert.match(ok.stdout, /SIMULATION ONLY/)
  assert.match(ok.stdout, /simulated app online/)
  assert.doesNotMatch(ok.stdout + ok.stderr, /Sweep lab|QQQQQQQQQQQQ|515151515151/i)
  const bad = run('synthetic-private-marker')
  assert.equal(bad.status, 1)
  assert.doesNotMatch(bad.stderr + bad.stdout, /synthetic-private-marker/)
})
