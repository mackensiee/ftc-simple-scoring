import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ActionError, applyAction, createState, DEFAULT_SCORING, finishExpired, leaderboardEntries, MATCH_DURATION, remainingTime,
} from '../src/domain.ts'
import { decodeState, StorageProblem } from '../src/persistence.ts'
import { matchHistoryCsv } from '../src/export.ts'

function tracker() {
  let now = 1_000_000
  // Fixed test point values so expectations don't depend on the configured defaults.
  let state = { ...createState('first', now), scoring: { ball: 1, hive: 20 } }
  let sequence = 0
  return {
    get state() { return state },
    wait(ms) { now += ms },
    remaining() { return remainingTime(state.current.timer, now) },
    act(type, args = {}) {
      const { revision, current } = state
      const updateId = `update-${++sequence}`
      const next = applyAction(finishExpired(state, now), { type, matchId: current.id, ...args }, now, updateId)
      if (next !== state) state = { ...next, revision: revision + 1, updateId, updatedAt: now }
      return state
    },
  }
}

test('timestamp timer pauses, resumes, and finishes once while scoring remains available', () => {
  const t = tracker()
  t.act('score', { team: 'red', kind: 'hive' })
  t.act('start')
  assert.equal(t.remaining(), MATCH_DURATION)
  t.wait(20_500)
  t.act('pause')
  t.act('score', { team: 'blue', kind: 'hive' })
  t.wait(200_000)
  assert.equal(t.remaining(), MATCH_DURATION - 20_500)
  t.act('resume')
  t.wait(MATCH_DURATION - 20_501)
  assert.equal(t.remaining(), 1)
  t.wait(1)
  t.act('expire')
  assert.equal(t.state.current.timer.status, 'finished')
  assert.equal(t.remaining(), 0)
  const finished = t.state
  t.wait(1_000)
  assert.equal(t.act('expire'), finished)
  t.act('score', { team: 'blue', kind: 'ball' })
  t.act('submit')
  assert.equal(t.state.history[0].result, 'blue')
  assert.equal(t.state.history[0].finishedAt, 1_200_000 + MATCH_DURATION) // start + 200 s paused + the match length
})

test('submission snapshots blank names, post-match entry is opt-in, and corrections update the same saved result', () => {
  const t = tracker()
  t.act('submit')
  assert.equal(t.state.history.length, 0)
  t.act('start')
  t.wait(MATCH_DURATION)
  const submitted = t.act('submit')
  assert.equal(submitted.history[0].result, 'tie')
  assert.deepEqual(submitted.history[0].names, { red: '', blue: '' })
  assert.equal(t.act('submit'), submitted)
  assert.equal(leaderboardEntries(t.state).length, 0)
  assert.throws(() => t.act('publish', { team: 'red', name: '   ' }), ActionError)
  t.act('publish', { team: 'red', name: '  Stingers ' })
  t.act('score', { team: 'red', kind: 'hive' })
  assert.equal(t.state.history.length, 1)
  assert.equal(t.state.history[0].result, 'red')
  assert.deepEqual(leaderboardEntries(t.state).map(({ name, score }) => [name, score]), [['Stingers', 20]])
  const oldId = t.state.current.id
  t.act('next')
  assert.notEqual(t.state.current.id, oldId)
  assert.deepEqual(t.state.current.scores, { red: 0, blue: 0 })
  assert.throws(() => t.act('score', { matchId: oldId, team: 'blue', kind: 'ball' }), ActionError)
  assert.equal(t.state.history[0].names.red, 'Stingers')
  assert.deepEqual(decodeState(JSON.stringify(t.state)), t.state)
})

test('unscoring uses configured points and corrects published results without going below zero', () => {
  const t = tracker()
  t.act('score', { team: 'red', kind: 'ball' })
  assert.throws(() => t.act('unscore', { team: 'red', kind: 'hive' }), /enough points/)
  t.act('unscore', { team: 'red', kind: 'ball' })
  assert.equal(t.state.current.scores.red, 0)
  t.act('score', { team: 'blue', kind: 'hive' })
  t.act('unscore', { team: 'blue', kind: 'hive' })
  assert.equal(t.state.current.scores.blue, 0)

  t.act('setScoring', { points: { ball: 3, hive: 8 } })
  t.act('score', { team: 'red', kind: 'ball' })
  t.act('score', { team: 'red', kind: 'hive' })
  t.act('score', { team: 'blue', kind: 'ball' })
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  t.act('publish', { team: 'red', name: 'Stingers' })

  t.act('unscore', { team: 'red', kind: 'hive' })
  assert.equal(t.state.history[0].result, 'tie')
  assert.equal(leaderboardEntries(t.state)[0].score, 3)
  t.act('unscore', { team: 'red', kind: 'ball' })
  assert.deepEqual(t.state.current.scores, { red: 0, blue: 3 })
  assert.equal(t.state.history[0].result, 'blue')
  assert.equal(leaderboardEntries(t.state)[0].score, 0)
  assert.throws(() => t.act('unscore', { team: 'red', kind: 'ball' }), /enough points/)
})

test('clear, individual restore, edits and deletion preserve ranking and history rules', () => {
  const t = tracker()
  for (let i = 0; i < 3; i++) {
    t.act('score', { team: 'red', kind: 'hive' })
    t.act('score', { team: 'blue', kind: 'ball' })
    t.act('start')
    t.wait(MATCH_DURATION)
    t.act('submit')
    t.act('publish', { team: 'red', name: 'Stingers' })
    t.act('publish', { team: 'blue', name: 'Bluebirds' })
    if (i < 2) t.act('next')
  }
  const [recent, middle, first] = t.state.history
  t.act('setLimit', { limit: 2 })
  assert.deepEqual(leaderboardEntries(t.state).map(row => row.matchId), [recent.id, middle.id])
  t.act('clearLeaderboard')
  t.act('edit', { id: middle.id, revision: middle.revision, scores: { red: 100, blue: 5 }, names: middle.names })
  assert.deepEqual(leaderboardEntries(t.state), [])
  assert.equal(t.state.history.length, 3)
  t.act('restore', { id: first.id })
  assert.deepEqual(leaderboardEntries(t.state).map(row => row.matchId), [first.id, first.id])
  t.act('delete', { id: first.id, revision: first.revision })
  assert.deepEqual(leaderboardEntries(t.state), [])
  assert.equal(t.state.history.length, 2)
  t.act('next')
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  t.act('publish', { team: 'blue', name: 'Newest' })
  assert.equal(leaderboardEntries(t.state)[0].name, 'Newest')
  assert.throws(() => t.act('edit', { id: middle.id, revision: middle.revision, scores: middle.scores, names: middle.names }), ActionError)
})

test('reset requires confirmation for points and detaches a submitted result', () => {
  const t = tracker()
  t.act('score', { team: 'red', kind: 'ball' })
  assert.throws(() => t.act('reset', { confirmed: false }), ActionError)
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  const saved = t.state.history[0]
  t.act('reset', { confirmed: true })
  t.act('score', { team: 'blue', kind: 'hive' })
  assert.equal(t.state.current.timer.status, 'ready')
  assert.equal(t.remaining(), MATCH_DURATION)
  assert.deepEqual(t.state.history, [saved])
  assert.notEqual(t.state.current.id, saved.id)
})

test('bulk deletion clears saved matches and requires a fresh review if the list changes', () => {
  const t = tracker()
  t.act('setLimit', { limit: 4 })
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  t.act('publish', { team: 'red', name: 'Stingers' })
  t.act('clearLeaderboard')
  const reviewedIds = t.state.history.map(match => match.id)

  t.act('next')
  t.act('score', { team: 'blue', kind: 'hive' })
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  t.act('publish', { team: 'blue', name: 'Bluebirds' })
  assert.deepEqual(leaderboardEntries(t.state).map(entry => entry.name), ['Bluebirds'])
  assert.throws(() => t.act('deleteAll', { matchIds: reviewedIds }), /match list changed/)
  assert.equal(t.state.history.length, 2)

  const beforeDelete = t.state
  const deleted = t.act('deleteAll', { matchIds: beforeDelete.history.map(match => match.id) })
  assert.deepEqual(deleted.history, [])
  assert.deepEqual(leaderboardEntries(deleted), [])
  assert.deepEqual(deleted.leaderboard, { limit: 4, excludedMatchIds: [], view: 'today' })
  assert.equal(deleted.current, beforeDelete.current)
  assert.equal(t.act('submit'), deleted)
  assert.deepEqual(decodeState(JSON.stringify(deleted)), deleted)
})

test('corrupt scores and unknown storage versions are detected', () => {
  const broken = createState('first', 1_000)
  broken.current.scores.red = -1
  assert.throws(() => decodeState(JSON.stringify(broken)), error => error instanceof StorageProblem && error.recoverable)
  assert.throws(() => decodeState('{'), error => error instanceof StorageProblem && error.recoverable)
  assert.throws(() => decodeState('{"schemaVersion":2}'), error => error instanceof StorageProblem && !error.recoverable)
})

test('existing history gains default points and edits only affect subsequent scoring', () => {
  const t = tracker()
  t.act('score', { team: 'red', kind: 'ball' })
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  const { scoring, ...legacy } = t.state
  assert.deepEqual(decodeState(JSON.stringify(legacy)), { ...legacy, scoring: { ...DEFAULT_SCORING } })

  t.act('setScoring', { points: { ball: 5, hive: 0 } })
  assert.deepEqual(t.state.current.scores, { red: 1, blue: 0 })
  const beforeZero = t.state
  assert.equal(t.act('score', { team: 'red', kind: 'hive' }), beforeZero)
  t.act('score', { team: 'red', kind: 'ball' })
  assert.equal(t.state.history[0].scores.red, 6)
  assert.throws(() => t.act('setScoring', { points: { ball: -1 } }), ActionError)
  assert.throws(() => t.act('setScoring', { points: { hive: 0.5 } }), ActionError)
  assert.deepEqual(decodeState(JSON.stringify(t.state)), t.state)
})

test('older saves default to Dark and theme changes preserve the match and history', () => {
  const t = tracker()
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  const initial = t.state
  const { theme, ...legacy } = initial
  assert.equal(theme, 'dark')
  assert.deepEqual(decodeState(JSON.stringify(legacy)), initial)
  assert.deepEqual(decodeState(JSON.stringify({ ...legacy, theme: 'unknown' })), initial)

  t.act('setTheme', { theme: 'navy' })
  const light = t.act('setTheme', { theme: 'light' })
  assert.equal(light.theme, 'light')
  assert.equal(light.current, initial.current)
  assert.equal(light.history, initial.history)
  assert.equal(t.act('setTheme', { theme: 'light' }), light)
  assert.throws(() => t.act('setTheme', { theme: 'unknown' }), ActionError)
  assert.deepEqual(decodeState(JSON.stringify(light)), light)

  const dark = t.act('setTheme', { theme: 'dark' })
  assert.equal(dark.current, light.current)
  assert.equal(dark.history, light.history)
  assert.deepEqual(decodeState(JSON.stringify({ ...dark, theme: 'inverse-light' })), dark)

  const offbrand = t.act('setTheme', { theme: 'dark-offbrand' })
  assert.equal(offbrand.theme, 'dark-offbrand')
  assert.deepEqual(decodeState(JSON.stringify(offbrand)), offbrand)

  const lightOffbrand = t.act('setTheme', { theme: 'light-offbrand' })
  assert.equal(lightOffbrand.theme, 'light-offbrand')
  assert.deepEqual(decodeState(JSON.stringify(lightOffbrand)), lightOffbrand)
})

test('saved Navy previews migrate to the final theme and keep match history', () => {
  const t = tracker()
  t.act('setTheme', { theme: 'navy' })
  t.act('score', { team: 'red', kind: 'ball' })
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  const preview = { ...t.state, navyPanelColor: 'dark-blue' }
  assert.deepEqual(decodeState(JSON.stringify(preview)), t.state)
})

test('CSV includes saved scores, handles quoted names, and exports excluded matches', () => {
  const t = tracker()
  t.act('score', { team: 'red', kind: 'hive' })
  t.act('score', { team: 'blue', kind: 'ball' })
  t.act('start')
  t.wait(MATCH_DURATION)
  t.act('submit')
  t.act('publish', { team: 'red', name: 'Robots, "Équipe"\nJunior' })
  t.act('publish', { team: 'blue', name: '=2+2' })
  t.act('clearLeaderboard')

  const header = 'Match ID,Finished at (UTC),Submitted at (UTC),Red Team name,Red Team score,Blue Team name,Blue Team score,Winner,Combined score\r\n'
  assert.equal(matchHistoryCsv([]), header)
  const finished = new Date(t.state.history[0].finishedAt).toISOString()
  assert.equal(
    matchHistoryCsv(t.state.history),
    header + `"first","${finished}","${finished}","Robots, ""Équipe""\nJunior",20,"'=2+2",1,"Red",21\r\n`,
  )
})
