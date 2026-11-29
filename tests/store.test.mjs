import assert from 'node:assert/strict'
import test from 'node:test'
import { createRelay } from '../server/lan-relay.js'
import { createState, DEFAULT_SCORING, leaderboardEntries, MATCH_DURATION } from '../src/domain.ts'
import { createMatchStore } from '../src/lan-sync.ts'
import { openRequest, request } from './lan-harness.mjs'

function browser(t, legacy = null) {
  let now = 1_000_000
  let unavailable = false
  const relay = createRelay({ now: () => now })
  const clients = []
  const streams = new Set()
  const originalGlobals = []

  function stub(name, value) {
    originalGlobals.push([name, Object.getOwnPropertyDescriptor(globalThis, name)])
    Object.defineProperty(globalThis, name, { configurable: true, value })
  }

  stub('localStorage', { getItem: () => legacy })
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (unavailable) throw new TypeError('Connection lost')
    return request(relay, url, options)
  })
  stub('EventSource', class {
    constructor(url) {
      streams.add(this)
      this.request = openRequest(relay, url, { onData: chunk => {
        const match = chunk.match(/data: (.+)\n\n/)
        if (match) queueMicrotask(() => this.onmessage?.({ data: match[1] }))
      } })
    }
    close() {
      streams.delete(this)
      this.request.close()
    }
  })
  t.after(() => {
    for (const { close } of clients) close()
    for (const [name, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })

  return {
    async connect() {
      const store = createMatchStore()
      const close = store.connect()
      const client = {
        store,
        close,
        action(type, args = {}) { return store.dispatch({ type, matchId: store.getSnapshot().state.current.id, ...args }) },
        get state() { return store.getSnapshot().state },
      }
      clients.push(client)
      await waitFor(client, ({ ready }) => ready)
      return client
    },
    async advance(ms) {
      now += ms
      await request(relay, '/api/state')
    },
    setOffline(value) {
      unavailable = value
      if (value) for (const stream of streams) stream.onerror?.()
    },
  }
}

async function waitFor(client, predicate) {
  if (predicate(client.store.getSnapshot())) return
  await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      unsubscribe()
      reject(new Error('The expected store update did not arrive.'))
    }, 1500)
    const unsubscribe = client.store.subscribe(() => {
      if (!predicate(client.store.getSnapshot())) return
      clearTimeout(deadline)
      unsubscribe()
      resolve()
    })
  })
}

test('connected devices serialize scores and duplicate submissions and exchange committed revisions', async t => {
  const app = browser(t)
  const operator = await app.connect()
  const secondOperator = await app.connect()
  const display = await app.connect()
  assert.equal(operator.state.current.id, secondOperator.state.current.id)
  assert.equal(operator.state.current.id, display.state.current.id)

  await Promise.all([
    operator.action('score', { team: 'red', kind: 'ball' }),
    secondOperator.action('score', { team: 'red', kind: 'hive' }),
    secondOperator.action('score', { team: 'blue', kind: 'hive' }),
  ])
  await waitFor(display, ({ state }) => state.revision === 3)
  assert.deepEqual(display.state.current.scores, { red: DEFAULT_SCORING.ball + DEFAULT_SCORING.hive, blue: DEFAULT_SCORING.hive })

  await secondOperator.action('start')
  const runningRevision = operator.state.revision
  await waitFor(display, ({ state }) => state.revision === runningRevision)
  await app.advance(MATCH_DURATION)
  const finishedRevision = runningRevision + 1
  await waitFor(display, ({ state }) => state.revision === finishedRevision)
  assert.equal(display.state.current.timer.status, 'finished')

  await Promise.all([
    operator.action('submit'),
    secondOperator.action('submit'),
    secondOperator.action('score', { team: 'blue', kind: 'ball' }),
  ])
  const submittedRevision = finishedRevision + 2
  await waitFor(display, ({ state }) => state.revision === submittedRevision)
  assert.equal(display.state.history.length, 1)
  assert.equal(display.state.history[0].result, 'tie')

  await Promise.all([
    operator.action('publish', { team: 'blue', name: 'Bluebirds' }),
    secondOperator.action('score', { team: 'blue', kind: 'hive' }),
  ])
  await waitFor(display, ({ state }) => state.revision === submittedRevision + 2)
  assert.equal(leaderboardEntries(display.state)[0].score, DEFAULT_SCORING.ball + 2 * DEFAULT_SCORING.hive)

  operator.close()
  secondOperator.close()
  display.close()
  const reopened = await app.connect()
  assert.deepEqual(reopened.state, display.state)
})

test('imports the old browser save and resynchronizes after a connection is lost', async t => {
  const legacy = createState('old-browser', 5000)
  legacy.revision = 1
  legacy.current.scores.red = 40
  const app = browser(t, JSON.stringify(legacy))
  const operator = await app.connect()
  assert.equal(operator.state.current.scores.red, 40)

  app.setOffline(true)
  assert.equal(operator.store.getSnapshot().status, 'error')
  await assert.rejects(operator.action('score', { team: 'red', kind: 'hive' }), /Connection/)
  app.setOffline(false)
  await operator.store.retry()
  await waitFor(operator, ({ ready }) => ready)
  await operator.action('score', { team: 'red', kind: 'hive' })
  assert.equal(operator.state.current.scores.red, 40 + DEFAULT_SCORING.hive)
})

test('reopening the app reconciles a timer that expired with all tabs closed', async t => {
  const app = browser(t)
  const operator = await app.connect()
  await operator.action('start')
  const running = operator.state
  operator.close()

  await app.advance(MATCH_DURATION + 40_000)
  const reopened = await app.connect()
  assert.equal(reopened.state.current.id, running.current.id)
  assert.equal(reopened.state.current.timer.status, 'finished')
  assert.equal(reopened.state.current.timer.finishedAt, running.current.timer.since + MATCH_DURATION)
  assert.equal(reopened.state.revision, running.revision + 1)
})

test('scoring uses the latest point settings across tabs and stores each changed value', async t => {
  const app = browser(t)
  const operator = await app.connect()
  const admin = await app.connect()
  await admin.action('setScoring', { points: { ball: 3 } })
  await admin.action('setScoring', { points: { hive: 15 } })
  await Promise.all([
    operator.action('score', { team: 'red', kind: 'ball' }),
    admin.action('score', { team: 'red', kind: 'hive' }),
  ])
  await waitFor(operator, ({ state }) => state.revision === 4)
  assert.deepEqual(operator.state.scoring, { ball: 3, hive: 15 })
  assert.equal(operator.state.current.scores.red, 18)
  const reopened = await app.connect()
  assert.deepEqual(reopened.state.scoring, { ball: 3, hive: 15 })
})

test('theme changes reach other tabs, preserve concurrent scoring, and survive reopening', async t => {
  const app = browser(t)
  const operator = await app.connect()
  const admin = await app.connect()
  const display = await app.connect()
  const id = display.state.current.id

  await Promise.all([
    admin.action('setTheme', { theme: 'navy' }),
    operator.action('score', { team: 'red', kind: 'ball' }),
  ])
  await waitFor(display, ({ state }) => state.revision === 2)
  assert.equal(display.state.theme, 'navy')
  assert.equal(display.state.current.id, id)
  assert.equal(display.state.current.scores.red, DEFAULT_SCORING.ball)

  await admin.action('setTheme', { theme: 'light' })
  await waitFor(display, ({ state }) => state.theme === 'light')
  await admin.action('setTheme', { theme: 'dark' })
  await waitFor(display, ({ state }) => state.theme === 'dark')
  await admin.action('setTheme', { theme: 'dark-offbrand' })
  await waitFor(display, ({ state }) => state.theme === 'dark-offbrand')
  await admin.action('setTheme', { theme: 'light-offbrand' })
  await waitFor(display, ({ state }) => state.theme === 'light-offbrand')
  const reopened = await app.connect()
  assert.equal(reopened.state.theme, 'light-offbrand')
  assert.equal(reopened.state.current.scores.red, DEFAULT_SCORING.ball)
})

test('simultaneous corrections cannot subtract the same points twice', async t => {
  const app = browser(t)
  const first = await app.connect()
  const second = await app.connect()
  const display = await app.connect()
  await first.action('score', { team: 'red', kind: 'hive' })
  await waitFor(second, ({ state }) => state.current.scores.red === DEFAULT_SCORING.hive)

  const outcomes = await Promise.allSettled([
    first.action('unscore', { team: 'red', kind: 'hive' }),
    second.action('unscore', { team: 'red', kind: 'hive' }),
  ])
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1)
  assert.match(outcomes.find(result => result.status === 'rejected').reason.message, /enough points/)
  await waitFor(display, ({ state }) => state.revision === 2)
  assert.equal(display.state.current.scores.red, 0)
})

test('bulk deletion is saved as one update and reaches open displays', async t => {
  const app = browser(t)
  const admin = await app.connect()
  const operator = await app.connect()
  const display = await app.connect()
  await operator.action('score', { team: 'red', kind: 'ball' })
  await operator.action('start')
  await app.advance(MATCH_DURATION)
  await operator.action('submit')
  await operator.action('publish', { team: 'red', name: 'Stingers' })
  await waitFor(display, ({ state }) => leaderboardEntries(state).length === 1)
  await waitFor(admin, ({ state }) => state.history.length === 1)

  const previousRevision = display.state.revision
  await admin.store.dispatch({ type: 'deleteAll', matchIds: admin.state.history.map(match => match.id) })
  await waitFor(display, ({ state }) => state.history.length === 0)
  assert.equal(display.state.revision, previousRevision + 1)
  assert.deepEqual(leaderboardEntries(display.state), [])
  assert.equal(display.state.current.scores.red, DEFAULT_SCORING.ball)
  assert.equal(display.state.current.submitted, true)
})
