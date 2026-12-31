'use strict'
// Hypotheses for a stock Cube, not firmware behavior. Everything stays in memory.
// A setup session models one deliberate attempt. No address, socket or timer.
const SWEEP = 'cube.sweep.test'
const APP = 'yeedi-app' // opaque profile, no assumption about Yeedi's server fields
const sessions = new WeakSet()

function simulatedCube({lb = 'accept', trusted = true, appAvailable = true} = {}) {
  if (!['accept', 'ignore', 'reject', 'volatile'].includes(lb) ||
      typeof trusted !== 'boolean' || typeof appAvailable !== 'boolean') {
    throw Error('Unknown simulation setting.')
  }
  let saved = APP, active = null, phase, service, writes = 0

  function connect(target) {
    active = null
    service = null
    if (target === SWEEP && !trusted) phase = 'certificate refused'
    else if (target === APP && !appAvailable) phase = 'app unavailable'
    else {
      phase = 'online'
      service = target
    }
  }

  function enterSetup() {
    service = null
    phase = 'setup'
    let pending = null

    function end(reason) {
      active = null
      phase = reason
      return reason
    }

    // Consume only the synthetic password check. Keep no frame, SSID or secret.
    function stage(target, password) {
      if (!Buffer.isBuffer(password) || password.length !== 12 ||
          !password.every(byte => byte === 0x51)) return end('wrong password')
      if (target === SWEEP && lb === 'reject') return end('server refused')
      pending = target === SWEEP && lb === 'ignore' ? APP : target
      phase = 'joining'
      return phase
    }

    const session = Object.freeze({
      offer(frame) {
        if (active !== session || phase !== 'setup') return 'closed'
        if (frame?.td !== 'SetApConfig' || frame.s !== 'Sweep lab' || frame.lb !== SWEEP ||
            Object.keys(frame).length !== 4) return end('invalid request')
        return stage(SWEEP, frame.p)
      },
      // A separate app flow. No fabricated SetApConfig for the way back.
      offerApp(password) {
        if (active !== session || phase !== 'setup') return 'closed'
        return stage(APP, password)
      },
      finish() {
        if (active !== session || phase !== 'joining') return 'closed'
        saved = lb === 'volatile' ? APP : pending
        writes++
        connect(pending)
        // Applying a profile and reaching its service are separate observations.
        return 'applied'
      },
      disconnect() {
        if (active !== session) return 'closed'
        return end('interrupted')
      }
    })
    sessions.add(session)
    active = session
    return session
  }

  connect(saved)
  return Object.freeze({
    enterSetup,
    restart() { connect(saved) },
    status() { return {simulated: true, phase, service, writes} },
    // Use current state, never a saved status from before setup.
    recovery({writerInactive} = {}) {
      return writerInactive === true && phase === 'online' && service === APP
        ? 'simulated app online' : 'recovery pending'
    }
  })
}

module.exports = {simulatedCube, SWEEP, APP, isSession: value => sessions.has(value)}
