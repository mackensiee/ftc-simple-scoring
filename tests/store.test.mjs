import assert from 'node:assert/strict'
import test from 'node:test'
import { leaderboardEntries, MATCH_DURATION } from '../src/domain.ts'
import { createMatchStore } from '../src/match-store.ts'
import { STORAGE_KEY } from '../src/persistence.ts'

function browser(t, { broadcast = true } = {}) {
  const target = new EventTarget()
  const values = new Map()
  const timers = new Map()
  const writes = []
  const clients = []
  let lock = Promise.resolve()
  let sequence = 0
  let now = 1_000_000
  const originalGlobals = []

  function stub(name, value) {
    originalGlobals.push([name, Object.getOwnPropertyDescriptor(globalThis, name)])
    Object.defineProperty(globalThis, name, { configurable: true, value })
  }

  stub('window', Object.assign(target, {
    setTimeout(callback, delay) {
      timers.set(++sequence, { callback, at: now + delay })
      return sequence
    },
    clearTimeout(id) { timers.delete(id) },
  }))
  stub('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  stub('navigator', { locks: {
    request(_key, callback) {
      const result = lock.then(callback)
      lock = result.catch(() => {})
      return result
    },
  } })
  stub('localStorage', {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      // Give a freshly initialized store fixed test points, so expectations don't depend on the configured defaults.
      if (key === STORAGE_KEY && !values.has(key)) {
        const initial = JSON.parse(value)
        if (initial.revision === 0) value = JSON.stringify({ ...initial, scoring: { ball: 1, hive: 20 } })
      }
      values.set(key, value)
      if (key === STORAGE_KEY) writes.push(JSON.parse(value))
    },
  })
  if (!broadcast) stub('BroadcastChannel', class { constructor() { throw new Error('BroadcastChannel unavailable') } })
  t.mock.method(Date, 'now', () => now)
  t.after(() => {
    for (const { close } of clients) close()
    for (const [name, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })

  return {
    writes,
    values,
    connect() {
      const store = createMatchStore()
      const close = store.connect()
      const client = {
        store,
        close,
        action(type, args = {}) { return store.dispatch({ type, matchId: store.getSnapshot().state.current.id, ...args }) },
        get state() { return store.getSnapshot().state },
      }
      clients.push(client)
      return client
    },
    advance(ms) {
      now += ms
      for (const [id, { callback, at }] of timers) {
        if (at <= now) {
          timers.delete(id)
          callback()
        }
      }
    },
    storageEvent() {
      target.dispatchEvent(Object.assign(new Event('storage'), { key: STORAGE_KEY }))
    },
    flush() { return lock },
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

test('separate stores serialize scores and duplicate submissions and exchange committed revisions', async t => {
  const app = browser(t)
  const operator = app.connect()
  const secondOperator = app.connect()
  const display = app.connect()
  await app.flush()
  assert.equal(app.writes.length, 1)
  assert.equal(operator.state.current.id, secondOperator.state.current.id)
  assert.equal(operator.state.current.id, display.state.current.id)

  await Promise.all([
    operator.action('score', { team: 'red', kind: 'ball' }),
    secondOperator.action('score', { team: 'red', kind: 'hive' }),
    secondOperator.action('score', { team: 'blue', kind: 'hive' }),
  ])
  await waitFor(display, ({ state }) => state.revision === 3)
  assert.deepEqual(display.state.current.scores, { red: 21, blue: 20 })

  await operator.action('start')
  const runningRevision = operator.state.revision
  await waitFor(display, ({ state }) => state.revision === runningRevision)
  app.advance(MATCH_DURATION)
  await app.flush()
  const finishedRevision = runningRevision + 1
  await waitFor(display, ({ state }) => state.revision === finishedRevision)
  assert.equal(display.state.current.timer.status, 'finished')
  assert.equal(app.writes.filter(state => state.current.timer.status === 'finished').length, 1)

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
  assert.equal(leaderboardEntries(display.state)[0].score, 41)
  assert.equal(new Set(app.writes.map(state => state.updateId)).size, app.writes.length)

  operator.close()
  secondOperator.close()
  display.close()
  const reopened = app.connect()
  await app.flush()
  assert.deepEqual(reopened.state, display.state)
})

test('storage events synchronize without BroadcastChannel and corruption recovery preserves the last good state', async t => {
  const app = browser(t, { broadcast: false })
  const operator = app.connect()
  const admin = app.connect()
  await app.flush()
  await operator.action('score', { team: 'red', kind: 'hive' })
  assert.equal(admin.state.current.scores.red, 0)
  app.storageEvent()
  assert.equal(admin.state.current.scores.red, 20)
  const previous = admin.state

  app.values.set(STORAGE_KEY, '{corrupt')
  app.storageEvent()
  assert.equal(admin.store.getSnapshot().status, 'error')
  assert.equal(admin.store.getSnapshot().problem.recoverable, true)
  assert.deepEqual(admin.state, previous)

  await admin.store.recover()
  app.storageEvent()
  assert.equal(operator.store.getSnapshot().status, 'synced')
  assert.notEqual(operator.state.generation, previous.generation)
  assert.deepEqual(operator.state.current, previous.current)
  assert.ok([...app.values].some(([key, value]) => key.startsWith(`${STORAGE_KEY}:recovery:`) && value === '{corrupt'))
})

test('reopening the app reconciles a timer that expired with all tabs closed', async t => {
  const app = browser(t)
  const operator = app.connect()
  await app.flush()
  await operator.action('start')
  const running = operator.state
  operator.close()

  app.advance(MATCH_DURATION + 40_000)
  const reopened = app.connect()
  await app.flush()
  assert.equal(reopened.state.current.id, running.current.id)
  assert.equal(reopened.state.current.timer.status, 'finished')
  assert.equal(reopened.state.current.timer.finishedAt, running.current.timer.since + MATCH_DURATION)
  assert.equal(reopened.state.revision, running.revision + 1)
})

test('scoring uses the latest point settings across tabs and stores each changed value', async t => {
  const app = browser(t)
  const operator = app.connect()
  const admin = app.connect()
  await app.flush()
  await Promise.all([
    admin.action('setScoring', { points: { ball: 3 } }),
    operator.action('score', { team: 'red', kind: 'ball' }),
    operator.action('setScoring', { points: { hive: 15 } }),
    admin.action('score', { team: 'red', kind: 'hive' }),
  ])
  await waitFor(operator, ({ state }) => state.revision === 4)
  assert.deepEqual(operator.state.scoring, { ball: 3, hive: 15 })
  assert.equal(operator.state.current.scores.red, 18)
  const reopened = app.connect()
  await app.flush()
  assert.deepEqual(reopened.state.scoring, { ball: 3, hive: 15 })
})

test('theme changes reach other tabs, preserve concurrent scoring, and survive reopening', async t => {
  const app = browser(t)
  const operator = app.connect()
  const admin = app.connect()
  const display = app.connect()
  await app.flush()
  const id = display.state.current.id

  await Promise.all([
    admin.action('setTheme', { theme: 'navy' }),
    operator.action('score', { team: 'red', kind: 'ball' }),
  ])
  await waitFor(display, ({ state }) => state.revision === 2)
  assert.equal(display.state.theme, 'navy')
  assert.equal(display.state.current.id, id)
  assert.equal(display.state.current.scores.red, 1)

  await admin.action('setTheme', { theme: 'light' })
  await waitFor(display, ({ state }) => state.theme === 'light')
  await admin.action('setTheme', { theme: 'dark' })
  await waitFor(display, ({ state }) => state.theme === 'dark')
  await admin.action('setTheme', { theme: 'dark-offbrand' })
  await waitFor(display, ({ state }) => state.theme === 'dark-offbrand')
  await admin.action('setTheme', { theme: 'light-offbrand' })
  await waitFor(display, ({ state }) => state.theme === 'light-offbrand')
  const reopened = app.connect()
  await app.flush()
  assert.equal(reopened.state.theme, 'light-offbrand')
  assert.equal(reopened.state.current.scores.red, 1)
})

test('simultaneous corrections cannot subtract the same points twice', async t => {
  const app = browser(t)
  const first = app.connect()
  const second = app.connect()
  const display = app.connect()
  await app.flush()
  await first.action('score', { team: 'red', kind: 'hive' })
  await waitFor(second, ({ state }) => state.current.scores.red === 20)

  const outcomes = await Promise.allSettled([
    first.action('unscore', { team: 'red', kind: 'hive' }),
    second.action('unscore', { team: 'red', kind: 'hive' }),
  ])
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1)
  assert.match(outcomes.find(result => result.status === 'rejected').reason.message, /enough points/)
  await waitFor(display, ({ state }) => state.revision === 2)
  assert.equal(display.state.current.scores.red, 0)
  assert.equal(app.writes.at(-1).current.scores.red, 0)
})

test('bulk deletion is saved as one update and reaches open displays', async t => {
  const app = browser(t)
  const admin = app.connect()
  const operator = app.connect()
  const display = app.connect()
  await app.flush()
  await operator.action('score', { team: 'red', kind: 'ball' })
  await operator.action('start')
  app.advance(MATCH_DURATION)
  await app.flush()
  await operator.action('submit')
  await operator.action('publish', { team: 'red', name: 'Stingers' })
  await waitFor(display, ({ state }) => leaderboardEntries(state).length === 1)
  await waitFor(admin, ({ state }) => state.history.length === 1)

  const commits = app.writes.length
  await admin.store.dispatch({ type: 'deleteAll', matchIds: admin.state.history.map(match => match.id) })
  await waitFor(display, ({ state }) => state.history.length === 0)
  assert.equal(app.writes.length, commits + 1)
  assert.deepEqual(app.writes.at(-1).history, [])
  assert.deepEqual(leaderboardEntries(display.state), [])
  assert.equal(display.state.current.scores.red, 1)
  assert.equal(display.state.current.submitted, true)
})
