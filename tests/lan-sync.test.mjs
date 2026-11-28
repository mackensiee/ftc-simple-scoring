import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { createRelay, isLoopback } from '../server/lan-relay.js'
import { createState } from '../src/domain.ts'
import { alignClock, isHostLaptop } from '../src/lan-sync.ts'

async function startRelay(t) {
  const relay = createRelay({ now: () => 5000 })
  const server = http.createServer((req, res) => relay(req, res, () => res.writeHead(404).end()))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

function nextFrame(response) {
  return new Promise((resolve, reject) => {
    let buffer = ''
    response.on('data', chunk => {
      buffer += chunk
      const match = buffer.match(/data: (.+)\n\n/)
      if (match) resolve(JSON.parse(match[1]))
    })
    response.on('error', reject)
  })
}

function watch(base) {
  return new Promise(resolve => http.get(`${base}/api/events`, resolve))
}

test('identifies loopback publishers and host page addresses', () => {
  assert.equal(isLoopback('127.0.0.1'), true)
  assert.equal(isLoopback('::ffff:127.0.0.1'), true)
  assert.equal(isLoopback('172.20.10.3'), false)
  assert.equal(isHostLaptop('127.0.0.1'), true)
  assert.equal(isHostLaptop('172.20.10.2'), false)
})

test('streams a published state to watchers with the host clock', async t => {
  const base = await startRelay(t)
  const response = await watch(base)
  const state = createState('gen-1', 1000)
  const publish = await fetch(`${base}/api/state`, { method: 'POST', body: JSON.stringify(state) })
  assert.equal(publish.status, 204)
  const frame = await nextFrame(response)
  assert.equal(frame.now, 5000)
  assert.deepEqual(JSON.parse(frame.state), state)
  response.destroy()
})

test('sends the latest state immediately to a new watcher', async t => {
  const base = await startRelay(t)
  const state = createState('gen-2', 2000)
  await fetch(`${base}/api/state`, { method: 'POST', body: JSON.stringify(state) })
  const response = await watch(base)
  const frame = await nextFrame(response)
  assert.equal(JSON.parse(frame.state).generation, 'gen-2')
  response.destroy()
})

test('rejects invalid state and ignores older updates', async t => {
  const base = await startRelay(t)
  assert.equal((await fetch(`${base}/api/state`, { method: 'POST', body: 'not json' })).status, 400)
  await fetch(`${base}/api/state`, { method: 'POST', body: JSON.stringify(createState('new', 3000)) })
  await fetch(`${base}/api/state`, { method: 'POST', body: JSON.stringify(createState('old', 1000)) })
  const response = await watch(base)
  const frame = await nextFrame(response)
  assert.equal(JSON.parse(frame.state).generation, 'new')
  response.destroy()
})

test('aligns a running timer to the viewing device clock', () => {
  const base = createState('gen', 0)
  const running = { ...base, current: { ...base.current, timer: { status: 'running', remaining: 60_000, since: 10_000 } } }
  const aligned = alignClock(running, 20_000, 23_000)
  assert.equal(aligned.current.timer.since, 13_000)
  assert.equal(running.current.timer.since, 10_000)
  assert.equal(alignClock(base, 20_000, 23_000), base)
})
