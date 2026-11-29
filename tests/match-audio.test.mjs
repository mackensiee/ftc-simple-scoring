import assert from 'node:assert/strict'
import test from 'node:test'
import { applyAction, createState, finishExpired, MATCH_DURATION } from '../src/domain.ts'
import { matchCue, openMatchAudio } from '../src/match-audio.ts'

test('sound cues follow match starts and finishes without replaying on resume or submission', () => {
  const now = 1000
  const act = (state, type, at) => applyAction(state, { type, matchId: state.current.id }, at, type)
  const ready = createState('first', now)
  const running = act(ready, 'start', now)
  const paused = act(running, 'pause', now + 1000)
  const resumed = act(paused, 'resume', now + 3000)
  const finished = finishExpired(resumed, now + MATCH_DURATION + 2000)
  const submitted = act(finished, 'submit', now + MATCH_DURATION + 3000)
  const next = act(submitted, 'next', now + MATCH_DURATION + 4000)

  assert.equal(matchCue(ready, running), 'start')
  assert.equal(matchCue(running, paused), null)
  assert.equal(matchCue(paused, resumed), null)
  assert.equal(matchCue(resumed, finished), 'finish')
  assert.equal(matchCue(finished, submitted), null)
  assert.equal(matchCue(finished, finished), null)
  assert.equal(matchCue(submitted, next), null)
  assert.equal(matchCue(next, act(next, 'start', now + MATCH_DURATION + 5000)), 'start')
  assert.equal(matchCue(running, { ...finished, generation: 'recovered' }), null)
})

test('each team countdown triggers the finish cue at its own deadline', () => {
  const now = 1000
  const ready = createState('first', now)
  const act = (state, team, command, at) => applyAction(state, {
    type: 'teamTimer', matchId: state.current.id, team, command,
  }, at, command)
  const redStarted = act(ready, 'red', 'start', now)
  const bothStarted = act(redStarted, 'blue', 'start', now + 4000)
  const redFinished = finishExpired(bothStarted, now + MATCH_DURATION)
  const bothFinished = finishExpired(redFinished, now + MATCH_DURATION + 4000)
  const redReset = act(redFinished, 'red', 'reset', now + MATCH_DURATION)

  assert.equal(matchCue(ready, redStarted), null)
  assert.equal(matchCue(redStarted, bothStarted), null)
  assert.equal(matchCue(bothStarted, redFinished), 'finish')
  assert.equal(matchCue(redFinished, bothFinished), 'finish')
  assert.equal(matchCue(bothFinished, bothFinished), null)
  assert.equal(matchCue(redFinished, redReset), null)
  assert.equal(bothFinished.current.timer.status, 'ready')
})

test('one Scoring tab loads both MP3s, plays the corresponding cues, and releases audio', async t => {
  const contexts = []
  const played = []
  const fetched = []
  let endUnavailable = false
  let lease
  let locked = false

  t.mock.method(globalThis, 'fetch', async url => {
    const file = url.pathname.split('/').at(-1)
    fetched.push(file)
    if (endUnavailable && file === 'ftc_match_end.mp3') return new Response(null, { status: 404 })
    return new Response(file)
  })

  class FakeAudioContext {
    state = 'suspended'
    currentTime = 5
    destination = {}

    constructor() { contexts.push(this) }
    async resume() { this.state = 'running' }
    async close() { this.state = 'closed' }
    async decodeAudioData(bytes) { return new TextDecoder().decode(bytes) }

    createBufferSource() {
      return {
        connect() {},
        disconnect() {},
        start() { played.push(this.buffer) },
      }
    }

    createGain() {
      return { connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }
    }

    createOscillator() {
      return {
        frequency: { value: 0 },
        connect: output => output,
        disconnect() {},
        start() { played.push(this.frequency.value) },
        stop() {},
      }
    }
  }

  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { AudioContext: FakeAudioContext, setTimeout, clearTimeout },
  })
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      locks: {
        async request(name, options, callback) {
          assert.equal(options.ifAvailable, true)
          if (locked) return callback(null)
          locked = true
          lease = Promise.resolve().then(() => callback({ name })).finally(() => { locked = false })
          return lease
        },
      },
    },
  })
  const outputs = []
  t.after(() => {
    outputs.forEach(output => output.close())
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else delete globalThis.window
    Object.defineProperty(globalThis, 'navigator', originalNavigator)
  })

  const first = openMatchAudio()
  outputs.push(first)
  assert.equal(contexts[0].state, 'running')
  await first.ready
  const second = openMatchAudio()
  outputs.push(second)
  await assert.rejects(second.ready, /already enabled/)
  assert.equal(contexts[1].state, 'closed')
  assert.equal(second.play('finish'), false)
  assert.deepEqual(fetched, ['ftc_match_start.mp3', 'ftc_match_end.mp3'])

  assert.equal(first.play('start'), true)
  assert.equal(first.play('finish'), true)
  assert.deepEqual(played, ['ftc_match_start.mp3', 'ftc_match_end.mp3'])

  first.close()
  await lease
  assert.equal(first.play('start'), false)

  endUnavailable = true
  const failed = openMatchAudio()
  outputs.push(failed)
  await assert.rejects(failed.ready, /match end sound could not be loaded/)
  assert.equal(contexts[2].state, 'closed')

  endUnavailable = false
  const replacement = openMatchAudio()
  outputs.push(replacement)
  await replacement.ready
  assert.equal(replacement.play('enabled'), true)
  assert.deepEqual(played, ['ftc_match_start.mp3', 'ftc_match_end.mp3', 660])
})

test('the Display can enable sounds without Web Locks, as on another device over plain HTTP', async t => {
  const played = []
  t.mock.method(globalThis, 'fetch', async url => new Response(url.pathname.split('/').at(-1)))

  class FakeAudioContext {
    state = 'suspended'
    destination = {}
    async resume() { this.state = 'running' }
    async close() { this.state = 'closed' }
    async decodeAudioData(bytes) { return new TextDecoder().decode(bytes) }
    createBufferSource() { return { connect() {}, disconnect() {}, start() { played.push(this.buffer) } } }
  }

  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext: FakeAudioContext, setTimeout, clearTimeout } })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else delete globalThis.window
    Object.defineProperty(globalThis, 'navigator', originalNavigator)
  })

  assert.throws(() => openMatchAudio(), /cannot enable match sounds/)
  const display = openMatchAudio({ exclusive: false })
  t.after(() => display.close())
  await display.ready
  assert.equal(display.play('start'), true)
  const now = 1000
  const ready = createState('teams', now)
  const start = (state, team) => applyAction(state, {
    type: 'teamTimer', matchId: state.current.id, team, command: 'start',
  }, now, team)
  const running = start(start(ready, 'red'), 'blue')
  const finished = finishExpired(running, now + MATCH_DURATION)
  const cue = matchCue(running, finished)
  assert.equal(cue, 'finish')
  assert.equal(display.play(cue), true)
  assert.deepEqual(played, ['ftc_match_start.mp3', 'ftc_match_end.mp3'])
  display.close()
  assert.equal(display.play('finish'), false)
})
