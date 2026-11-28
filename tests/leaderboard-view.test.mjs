import assert from 'node:assert/strict'
import test from 'node:test'
import { ActionError, applyAction, createState, leaderboardEntries, MATCH_DURATION, periodStart, RECENT_WINDOW } from '../src/domain.ts'
import { decodeState } from '../src/persistence.ts'

function withEntry(state, finishedAt, name, score) {
  const id = `${name}-${finishedAt}`
  const record = {
    id, scores: { red: score, blue: 0 }, names: { red: name, blue: '' }, included: { red: true, blue: false },
    finishedAt, submittedAt: finishedAt, duration: MATCH_DURATION, result: score ? 'red' : 'tie', revision: 1,
  }
  return { ...state, revision: state.revision + 1, history: [record, ...state.history] }
}

const names = entries => entries.map(entry => entry.name)

test('new state shows best of today beside the match, and both can be switched without touching history', () => {
  const state = createState('gen', 0)
  assert.equal(state.leaderboard.view, 'today')
  assert.equal(state.displayLayout, 'split')

  const rotating = applyAction(state, { type: 'setLeaderboardView', view: 'rotate' }, 0, 'u1')
  assert.equal(rotating.leaderboard.view, 'rotate')
  assert.equal(rotating.history, state.history)
  assert.equal(applyAction(rotating, { type: 'setLeaderboardView', view: 'rotate' }, 0, 'u2'), rotating)
  assert.throws(() => applyAction(state, { type: 'setLeaderboardView', view: 'week' }, 0, 'u3'), ActionError)

  const boardOnly = applyAction(state, { type: 'setDisplayLayout', layout: 'leaderboard' }, 0, 'u4')
  assert.equal(boardOnly.displayLayout, 'leaderboard')
  assert.equal(applyAction(boardOnly, { type: 'setDisplayLayout', layout: 'leaderboard' }, 0, 'u5'), boardOnly)
  assert.throws(() => applyAction(state, { type: 'setDisplayLayout', layout: 'tiny' }, 0, 'u6'), ActionError)
})

test('the 30-minute period starts at :00 or :30 and lists every team in it', () => {
  const blockStart = 1000 * RECENT_WINDOW
  assert.equal(periodStart('recent', blockStart + 29 * 60_000), blockStart)
  assert.equal(periodStart('recent', blockStart + RECENT_WINDOW), blockStart + RECENT_WINDOW)

  let state = createState('gen', 0)
  state = withEntry(state, blockStart - 60_000, 'Earlier', 90)
  for (let index = 0; index < 14; index += 1) state = withEntry(state, blockStart + index * 60_000, `Team ${index}`, index)
  const now = blockStart + 20 * 60_000
  const recent = leaderboardEntries(state, { since: periodStart('recent', now), limit: Number.POSITIVE_INFINITY })
  assert.equal(recent.length, 14)
  assert.equal(recent[0].name, 'Team 13')
  assert.ok(!names(recent).includes('Earlier'))
  assert.equal(state.history.length, 15)
})

test('today counts from local midnight and honours the requested limit', () => {
  const noon = new Date(2026, 10, 28, 12, 0).getTime()
  let state = createState('gen', 0)
  state = withEntry(state, new Date(2026, 10, 27, 18, 0).getTime(), 'Yesterday', 100)
  state = withEntry(state, new Date(2026, 10, 28, 9, 0).getTime(), 'Morning', 40)
  state = withEntry(state, noon - 60_000, 'Lunch', 60)

  const since = periodStart('today', noon)
  assert.deepEqual(names(leaderboardEntries(state, { since, limit: 10 })), ['Lunch', 'Morning'])
  assert.deepEqual(names(leaderboardEntries(state, { since, limit: 1 })), ['Lunch'])
  assert.deepEqual(names(leaderboardEntries(state)), ['Yesterday', 'Lunch', 'Morning'])
})

test('matches saved at an earlier match length still load', () => {
  const saved = withEntry(createState('gen', 0), 1000, 'Two minute team', 5)
  const twoMinute = { ...saved, history: saved.history.map(match => ({ ...match, duration: 120_000 })) }
  assert.equal(decodeState(JSON.stringify(twoMinute)).history[0].duration, 120_000)
})

test('older saves gain the default view and layout, and retired views fall back to best of today', () => {
  const saved = createState('gen', 0)
  const { displayLayout: _layout, ...withoutLayout } = saved
  const { view: _view, ...leaderboard } = saved.leaderboard
  const decoded = decodeState(JSON.stringify({ ...withoutLayout, leaderboard }))
  assert.equal(decoded.leaderboard.view, 'today')
  assert.equal(decoded.displayLayout, 'split')

  const retired = decodeState(JSON.stringify({ ...saved, leaderboard: { ...saved.leaderboard, view: 'recent' } }))
  assert.equal(retired.leaderboard.view, 'today')
})
