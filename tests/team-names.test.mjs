import assert from 'node:assert/strict'
import test from 'node:test'
import { applyAction, createState, finishExpired, leaderboardEntries, MATCH_DURATION, MAX_TEAM_NAME_LENGTH } from '../src/domain.ts'
import { decodeState } from '../src/persistence.ts'

function playedMatch(names) {
  let now = 1_000_000
  let state = { ...createState('gen', now), scoring: { ball: 1, hive: 20 } }
  const act = (action, extra = {}) => { state = applyAction(state, { type: action, matchId: state.current.id, ...extra }, now, `u${now}`) }
  for (const [team, name] of Object.entries(names)) act('setTeamName', { team, name })
  act('start')
  act('score', { team: 'red', kind: 'hive' })
  act('score', { team: 'blue', kind: 'ball' })
  now += MATCH_DURATION
  state = finishExpired(state, now)
  return { get state() { return state }, act }
}

test('teams named before submitting go straight onto the leaderboard with those names', () => {
  const match = playedMatch({ red: '  Alex, Sam  ', blue: 'Team 1234' })
  match.act('submit')
  const [record] = match.state.history
  assert.deepEqual(record.names, { red: 'Alex, Sam', blue: 'Team 1234' })
  assert.deepEqual(record.included, { red: true, blue: true })
  assert.deepEqual(leaderboardEntries(match.state).map(({ name, score }) => [name, score]), [['Alex, Sam', 20], ['Team 1234', 1]])
})

test('an unnamed team is kept in history but not added to the leaderboard', () => {
  const match = playedMatch({ red: 'Stingers' })
  match.act('submit')
  assert.deepEqual(match.state.history[0].included, { red: true, blue: false })
  assert.deepEqual(leaderboardEntries(match.state).map(entry => entry.name), ['Stingers'])
})

test('naming a team after submitting updates the saved result and adds it to the leaderboard', () => {
  const match = playedMatch({})
  match.act('submit')
  assert.deepEqual(leaderboardEntries(match.state), [])
  match.act('setTeamName', { team: 'blue', name: 'Late Arrivals' })
  assert.equal(match.state.history[0].names.blue, 'Late Arrivals')
  assert.deepEqual(leaderboardEntries(match.state).map(entry => entry.name), ['Late Arrivals'])
})

test('team names are capped, reset for the next match, and default on older saves', () => {
  const match = playedMatch({ red: 'x'.repeat(MAX_TEAM_NAME_LENGTH + 20) })
  assert.equal(match.state.current.names.red.length, MAX_TEAM_NAME_LENGTH)
  match.act('submit')
  match.act('next')
  assert.deepEqual(match.state.current.names, { red: '', blue: '' })

  const saved = createState('gen', 0)
  const { names: _names, ...current } = saved.current
  assert.deepEqual(decodeState(JSON.stringify({ ...saved, current })).current.names, { red: '', blue: '' })
})

test('after the clock runs out, the next match can start without submitting and nothing is saved', () => {
  let now = 1_000_000
  let state = createState('gen', now)
  const act = type => { state = applyAction(state, { type, matchId: state.current.id }, now, `u${now}`) }
  act('start')
  assert.equal(applyAction(state, { type: 'next', matchId: state.current.id }, now, 'early'), state)
  now += MATCH_DURATION
  state = finishExpired(state, now)
  const finishedId = state.current.id
  act('next')
  assert.notEqual(state.current.id, finishedId)
  assert.equal(state.current.timer.status, 'ready')
  assert.deepEqual(state.history, [])
})
