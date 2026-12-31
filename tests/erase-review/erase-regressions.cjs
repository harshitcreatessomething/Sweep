'use strict'
// Run from the Sweep checkout. Every server is a synthetic loopback fixture.
// No real accounts, maps or command transports are used.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { cloud, boot, d1, browser, square, id } = require(path.resolve('archive-fixture.cjs'))
const erase = { op: 'erase', confirm: true }

async function setup(t, local = false) {
  cloud.reset()
  t.after(() => assert.deepEqual(cloud.writes(), []))
  const net = local ? null : await d1(t)
  const start = () => boot(t, net?.archive() ?? null)
  const server = await start()
  const owner = browser()
  await owner.open(server)
  server.draw([square('1')])
  await owner.read(server)
  assert.equal((await owner.name(server, '1', ['Sample'])).status, 200)
  assert.equal(owner.names()['1'], 'Sample')
  return { server, owner, net, start }
}

test('an unanswered deletion-marker lookup cannot republish an old browser copy', async t => {
  const { server, owner, net, start } = await setup(t)
  const old = browser(undefined, owner.backup)
  assert.equal((await owner.call(server, erase)).erased, true)
  assert.ok(!net.rows().some(r => r.id === id('1')))
  await server.stop()
  const next = await start()
  net.mode = 'down'
  const selection = await old.open(next)
  net.mode = null
  if (selection.status === 200) {
    next.draw([square('1')])
    await old.read(next)
  }
  await next.stop()
  const fresh = await start(), clean = browser()
  assert.equal((await clean.open(fresh)).status, 200)
  fresh.draw([square('1')])
  assert.equal((await clean.read(fresh)).status, 200)
  assert.notEqual(clean.names()['1'], 'Sample', 'A third browser recovered deleted data')
})

test('a second server cannot serve a deleted floor to an existing session', async t => {
  const { server, owner, start } = await setup(t)
  const second = await start(), peer = browser(undefined, owner.backup)
  await peer.open(second)
  second.draw([square('1')])
  await peer.read(second)
  assert.equal(peer.names()['1'], 'Sample')
  assert.equal((await owner.call(server, erase)).erased, true)
  const response = await peer.read(second)
  assert.ok([401,403,409].includes(response.status) || response.floor?.edits?.['1'] === undefined,
    'The old session can still read the floor on a second server')
})

test('a stale idle reading cannot sign the owner out while cleaning', async t => {
  const { server, owner } = await setup(t)
  cloud.data.getCleanInfo_V2 = { state: 'clean' }
  const response = await owner.call(server, erase)
  assert.equal(response.status, 409, 'Erase succeeded with a stale idle snapshot')
  assert.equal((await owner.read(server)).status, 200)
})

test('local-only deletion also removes an inactive floor', async t => {
  const { server, owner } = await setup(t, true)
  await server.floor('2')
  server.draw([square('1')])
  await owner.read(server)
  assert.equal((await owner.name(server, '1', ['Other'])).status, 200)
  const files = () => fs.readdirSync(server.dir).filter(name => name.endsWith('.floor')).length
  assert.ok(files() >= 2)
  assert.equal((await owner.call(server, erase)).erased, true)
  assert.equal(files(), 0, 'An encrypted floor remains after reported success')
})

test('unpairing a Cube cannot remove it from the deletion scope', async t => {
  const { server, net, start } = await setup(t)
  await server.stop()
  assert.ok(net.rows().some(r => r.id === id('1')))
  const { EcovacsAPI } = require(require.resolve('ecovacs-deebot', { paths: [process.cwd()] }))
  const before = EcovacsAPI.prototype.devices
  t.after(() => { EcovacsAPI.prototype.devices = before })
  EcovacsAPI.prototype.devices = async () => [{ class: 'delg6a', did: 'replacement', resource: 'r', nick: 'Other' }]
  const next = await start(), sameAccount = browser()
  assert.equal((await sameAccount.open(next)).status, 200)
  await sameAccount.read(next)
  assert.equal((await sameAccount.call(next, erase)).erased, true)
  assert.equal(net.rows().some(r => r.id === id('1')), false, 'Previously paired Cube is still stored')
})

test('a remembered sign-in cannot return after a local-only server restarts', async t => {
  const { server, owner, start } = await setup(t, true)
  const phone = browser()
  await phone.open(server, true)
  const cookie = phone.cookie
  assert.ok(cookie.includes('.'))
  assert.equal((await owner.call(server, erase)).erased, true)
  await server.stop()
  const restarted = await start()
  phone.cookie = cookie
  const resumed = await phone.call(restarted, { op: 'session' })
  assert.ok(resumed.login === true || resumed.status === 401, 'A remembered session was silently restored')
})

test('a second tab cannot start a mock cleaning during erase', { timeout: 6000 }, async t => {
  cloud.reset()
  const { create } = require(path.resolve('hosted.cjs'))
  const net = await d1(t)
  const server = await boot(t, net.archive(), {
    app: options => create({ ...options, enableRemote: true, testEmail: 'owner@example.invalid' })
  })
  const owner = browser(), second = browser()
  await owner.open(server)
  await second.open(server)
  const { ticket } = await second.read(server)
  assert.ok(ticket)
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  net.gate = async request => {
    if (request.op === 'erase') {
      entered.resolve()
      await release.promise
    }
  }
  const deleting = owner.call(server, erase)
  let response
  try {
    await Promise.race([entered.promise, deleting.then(() => assert.fail('Did not reach archive deletion'))])
    response = await second.call(server, { op: 'control', action: 'Start', ticket })
  } finally {
    release.resolve()
    await deleting
  }
  assert.deepEqual(cloud.writes(), [], 'A movement command reached the mock during deletion')
  assert.notEqual(response.status, 200)
})
