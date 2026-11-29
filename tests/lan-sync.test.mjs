import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createRelay } from '../server/lan-relay.js'
import { createState, DEFAULT_SCORING, MATCH_DURATION, remainingTime } from '../src/domain.ts'
import { alignClock } from '../src/lan-sync.ts'
import { openRequest, readState, request } from './lan-harness.mjs'

function command(relay, state, id, action, ip = '192.168.1.3') {
  return request(relay, '/api/actions', { method: 'POST', ip, body: JSON.stringify({
    id, generation: state.generation, action,
  }) })
}

test('streams match controls from different LAN devices to existing and new watchers', async t => {
  let now = 5000
  const relay = createRelay({ now: () => now })
  const frames = []
  const watch = openRequest(relay, '/api/events', {
    ip: '192.168.1.5',
    onData(chunk) {
      const match = chunk.match(/data: (.+)\n\n/)
      if (match) frames.push(JSON.parse(match[1]))
    },
  })
  t.after(watch.close)
  const initial = JSON.parse(frames[0].state)
  const { id: matchId } = initial.current

  assert.equal((await command(relay, initial, 'start', { type: 'start', matchId })).status, 200)
  assert.equal(JSON.parse(frames.at(-1).state).current.timer.status, 'running')
  assert.equal(frames.at(-1).now, 5000)

  now += 1000
  assert.equal((await command(relay, initial, 'pause', { type: 'pause', matchId }, '192.168.1.4')).status, 200)
  const paused = JSON.parse(frames.at(-1).state)
  assert.deepEqual(paused.current.timer, { status: 'paused', remaining: MATCH_DURATION - 1000 })

  now += 1000
  assert.equal((await command(relay, initial, 'resume', { type: 'resume', matchId }, '192.168.1.6')).status, 200)
  now += MATCH_DURATION
  const newWatcher = openRequest(relay, '/api/events', { onData(chunk) {
    const match = chunk.match(/data: (.+)\n\n/)
    assert.equal(JSON.parse(JSON.parse(match[1]).state).current.timer.status, 'finished')
  } })
  t.after(newWatcher.close)
  assert.equal(JSON.parse(frames.at(-1).state).current.timer.status, 'finished')
  assert.equal((await command(relay, initial, 'submit', { type: 'submit', matchId }, '192.168.1.7')).status, 200)
  assert.equal(JSON.parse(frames.at(-1).state).history.length, 1)
})

test('imports an existing browser save once after a device has loaded the empty tracker', async () => {
  const relay = createRelay({ now: () => 5000 })
  const initial = await readState(await request(relay, '/api/state'))
  const legacy = createState('old-browser', 3000)
  legacy.revision = 4
  legacy.current.scores.red = 35
  legacy.theme = 'navy'
  delete legacy.matchDuration
  delete legacy.current.teamTimers
  const importState = state => request(relay, '/api/state', { method: 'POST', body: JSON.stringify(state) })

  assert.equal((await request(relay, '/api/state', { method: 'POST', body: 'not json' })).status, 400)
  const migrated = await readState(await importState(legacy))
  assert.notEqual(migrated.generation, initial.generation)
  assert.equal(migrated.current.scores.red, 35)
  assert.equal(migrated.theme, 'navy')
  assert.equal(migrated.matchDuration, MATCH_DURATION)
  assert.deepEqual(migrated.current.teamTimers, { red: { status: 'ready' }, blue: { status: 'ready' } })
  assert.equal((await command(relay, initial, 'stale', { type: 'start', matchId: initial.current.id })).status, 409)
  assert.equal((await command(relay, migrated, 'change-theme', { type: 'setTheme', theme: 'light' })).status, 200)
  const after = await readState(await importState(legacy))
  assert.equal(after.generation, migrated.generation)
  assert.equal(after.theme, 'light')
})

test('resumes saved state after a restart and deduplicates a retried action', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'ftc-lan-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'state.json')
  const relay = createRelay({ filename, now: () => 5000 })
  const state = await readState(await request(relay, '/api/state'))
  const score = { type: 'score', matchId: state.current.id, team: 'blue', kind: 'ball' }
  const saved = await readState(await command(relay, state, 'score', score))
  const restarted = createRelay({ filename, now: () => 7000 })
  assert.deepEqual(await readState(await request(restarted, '/api/state')), saved)
  assert.deepEqual(await readState(await command(restarted, state, 'score', score)), saved)
  assert.equal(saved.current.scores.blue, DEFAULT_SCORING.ball)
})

test('the server finishes and saves a match with all pages closed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const directory = mkdtempSync(join(tmpdir(), 'ftc-lan-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'state.json')
  let now = 5000
  const relay = createRelay({ filename, now: () => now })
  const state = await readState(await request(relay, '/api/state'))
  await command(relay, state, 'start', { type: 'start', matchId: state.current.id })

  now += MATCH_DURATION
  t.mock.timers.tick(MATCH_DURATION)
  const saved = JSON.parse(JSON.parse(readFileSync(filename, 'utf8')).state)
  assert.deepEqual(saved.current.timer, { status: 'finished', finishedAt: now })
})

test('rejects malformed actions and stale match IDs without overwriting shared state', async () => {
  const relay = createRelay()
  const state = await readState(await request(relay, '/api/state'))
  assert.equal((await command(relay, state, 'bad-team', { type: 'score', matchId: state.current.id, team: 'green', kind: 'ball' })).status, 400)
  assert.equal((await command(relay, state, 'bad-timer-command', { type: 'teamTimer', matchId: state.current.id, team: 'blue', command: 'restart' })).status, 400)
  assert.equal((await command(relay, state, 'old-match', { type: 'start', matchId: 'previous-match' })).status, 409)
  assert.deepEqual(await readState(await request(relay, '/api/state')), state)
})

test('aligns running timers to the viewing device clock', () => {
  const base = createState('gen', 0)
  const running = { ...base, current: { ...base.current, timer: { status: 'running', remaining: 60_000, since: 10_000 } } }
  const aligned = alignClock(running, 20_000, 23_000)
  assert.equal(aligned.current.timer.since, 13_000)
  assert.equal(running.current.timer.since, 10_000)
  const teams = { ...base, current: { ...base.current, teamTimers: {
    red: { status: 'running', remaining: 60_000, since: 15_000 }, blue: { status: 'paused', remaining: 20_000 },
  } } }
  assert.deepEqual(alignClock(teams, 20_000, 23_000).current.teamTimers, {
    red: { status: 'running', remaining: 60_000, since: 18_000 }, blue: { status: 'paused', remaining: 20_000 },
  })
  assert.equal(alignClock(base, 20_000, 23_000), base)
})

test('team timers accept independent controls and expire on their own deadlines', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const directory = mkdtempSync(join(tmpdir(), 'ftc-team-timers-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'state.json')
  let now = 5000
  const relay = createRelay({ filename, now: () => now })
  let current
  const watch = openRequest(relay, '/api/events', { onData(chunk) {
    const match = chunk.match(/data: (.+)\n\n/)
    if (match) current = JSON.parse(JSON.parse(match[1]).state).current
  } })
  t.after(watch.close)

  const state = await readState(await request(relay, '/api/state'))
  const matchId = state.current.id
  async function control(team, timerCommand) {
    const ip = team === 'red' ? '192.168.1.3' : '192.168.1.4'
    const response = await command(relay, state, `${team}-${timerCommand}`, {
      type: 'teamTimer', team, command: timerCommand, matchId,
    }, ip)
    assert.equal(response.status, 200)
  }

  function advance(ms) {
    now += ms
    t.mock.timers.tick(ms)
  }

  await control('red', 'start')
  assert.equal(current.teamTimers.blue.status, 'ready')
  advance(4000)
  await control('blue', 'start')
  await control('red', 'pause')
  assert.deepEqual(current.teamTimers.red, { status: 'paused', remaining: MATCH_DURATION - 4000 })
  advance(3000)
  await control('red', 'resume')
  advance(MATCH_DURATION - 4000)
  assert.deepEqual(current.teamTimers.red, { status: 'finished', finishedAt: now })
  assert.equal(current.teamTimers.blue.status, 'running')
  await control('red', 'reset')
  assert.equal(current.teamTimers.red.status, 'ready')
  assert.equal(current.teamTimers.blue.status, 'running')
  advance(1000)
  assert.deepEqual(current.teamTimers.blue, { status: 'finished', finishedAt: now })
  assert.equal(current.timer.status, 'ready')
  assert.equal(current.submitted, false)

  const restarted = createRelay({ filename, now: () => now })
  assert.deepEqual((await readState(await request(restarted, '/api/state'))).current, current)
})

test('timer duration settings synchronize and apply when each timer starts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const directory = mkdtempSync(join(tmpdir(), 'ftc-timer-duration-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'state.json')
  let now = 5000
  const relay = createRelay({ filename, now: () => now })
  let latest
  const watch = openRequest(relay, '/api/events', { onData(chunk) {
    const match = chunk.match(/data: (.+)\n\n/)
    if (match) latest = JSON.parse(JSON.parse(match[1]).state)
  } })
  t.after(watch.close)
  const initial = latest
  const matchId = initial.current.id
  const changeDuration = duration => command(relay, initial, `duration-${duration}`, { type: 'setMatchDuration', duration })
  const control = (id, action) => command(relay, initial, id, { ...action, matchId }, '192.168.1.4')
  function advance(ms) {
    now += ms
    t.mock.timers.tick(ms)
  }

  assert.equal((await changeDuration(1500)).status, 400)
  assert.equal((await changeDuration(90_000)).status, 200)
  assert.equal(latest.matchDuration, 90_000)
  await control('start-match', { type: 'start' })
  await control('start-red', { type: 'teamTimer', team: 'red', command: 'start' })
  advance(10_000)
  await control('pause-red', { type: 'teamTimer', team: 'red', command: 'pause' })
  assert.equal((await changeDuration(30_000)).status, 200)
  assert.equal(remainingTime(latest.current.timer, now), 80_000)
  assert.deepEqual(latest.current.teamTimers.red, { status: 'paused', remaining: 80_000 })

  await control('start-blue', { type: 'teamTimer', team: 'blue', command: 'start' })
  advance(30_000)
  assert.deepEqual(latest.current.teamTimers.blue, { status: 'finished', finishedAt: now })
  await control('resume-red', { type: 'teamTimer', team: 'red', command: 'resume' })
  assert.equal(remainingTime(latest.current.teamTimers.red, now), 80_000)
  advance(50_000)
  await control('submit', { type: 'submit' })
  assert.equal(latest.history[0].duration, 90_000)

  const restarted = createRelay({ filename, now: () => now })
  assert.deepEqual(await readState(await request(restarted, '/api/state')), latest)
})
