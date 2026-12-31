'use strict'
// In-process sender for the setup rehearsal only. No credentials or hosts as input.
const {simulatedCube, isSession, SWEEP} = require('./setup-cube.cjs')

function send(session, options = {}) {
  if (!isSession(session)) throw Error('Use a simulated setup session.')
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      Object.keys(options).some(k => !['wrongPassword', 'loss', 'returnToApp'].includes(k))) {
    throw Error('Only simulation switches are accepted.')
  }
  const {wrongPassword = false, loss = 'none', returnToApp = false} = options
  if (typeof wrongPassword !== 'boolean' || typeof returnToApp !== 'boolean' ||
      !['none', 'halfway', 'reply'].includes(loss)) throw Error('Invalid simulation switch.')

  // A disposable stand-in for p. Never encode a wire packet or keep the buffer.
  const p = Buffer.alloc(12, wrongPassword ? 0 : 0x51)
  let result
  try {
    result = returnToApp ? session.offerApp(p) :
      session.offer({td: 'SetApConfig', s: 'Sweep lab', p, lb: SWEEP})
  } finally {
    p.fill(0)
  }
  if (result !== 'joining') return result
  if (loss === 'halfway') {
    session.disconnect()
    return 'unknown'
  }
  const reply = session.finish()
  return loss === 'reply' ? 'unknown' : reply
}

if (require.main === module) {
  if (process.argv.length !== 2) {
    console.error('Simulation only. No arguments or credentials accepted.')
    process.exitCode = 1
  } else {
    const cube = simulatedCube()
    console.log('SIMULATION ONLY. No network or robot. Custom server support on the Cube is unknown.')
    console.log('Sweep setup:', send(cube.enterSetup()), cube.status().service)
    cube.restart()
    console.log('After simulated restart:', cube.status().service)
    console.log('App setup:', send(cube.enterSetup(), {returnToApp: true}), cube.recovery({writerInactive: true}))
  }
}

module.exports = {send}
