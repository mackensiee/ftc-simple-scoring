import assert from 'node:assert/strict'
import test from 'node:test'
import { applyAction, createState, DEFAULT_SCORING } from '../src/domain.ts'
import { matchCue } from '../src/match-audio.ts'
import { decodeState } from '../src/persistence.ts'

test('tipping the hive plays the hive cue; balls and corrections do not', () => {
  const ready = createState('gen', 0)
  const started = applyAction(ready, { type: 'start', matchId: ready.current.id }, 1000, 'u1')
  const act = (state, type, kind) => applyAction(state, { type, matchId: state.current.id, team: 'red', kind }, 2000, 'u')
  const tipped = act(started, 'score', 'hive')
  assert.equal(tipped.current.hiveTips, 1)
  assert.equal(matchCue(started, tipped), 'hive')
  const ball = act(tipped, 'score', 'ball')
  assert.equal(matchCue(tipped, ball), null)
  const corrected = act(ball, 'unscore', 'hive')
  assert.equal(corrected.current.hiveTips, 1)
  assert.equal(matchCue(ball, corrected), null)
  assert.equal(matchCue(ready, started), 'start')
})

test('points default to 10 per ball and 50 per hive tip', () => {
  assert.deepEqual(createState('gen', 0).scoring, { ball: 10, hive: 50 })
  assert.deepEqual(DEFAULT_SCORING, { ball: 10, hive: 50 })
})

test('saves still on the original 1 / 20 points move to 10 / 50 once; chosen points are kept', () => {
  const current = createState('gen', 0)
  const { scoringVersion: _version, ...legacy } = current
  const { hiveTips: _tips, ...legacyMatch } = current.current
  const old = { ...legacy, current: legacyMatch, scoring: { ball: 1, hive: 20 } }
  const migrated = decodeState(JSON.stringify(old))
  assert.deepEqual(migrated.scoring, { ball: 10, hive: 50 })
  assert.equal(migrated.current.hiveTips, 0)

  assert.deepEqual(decodeState(JSON.stringify({ ...old, scoring: { ball: 3, hive: 15 } })).scoring, { ball: 3, hive: 15 })
  assert.deepEqual(decodeState(JSON.stringify({ ...migrated, scoring: { ball: 1, hive: 20 } })).scoring, { ball: 1, hive: 20 })
})
