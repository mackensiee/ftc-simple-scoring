import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { ActionError, applyAction, createState, finishExpired, remainingTime } from '../src/domain.ts'
import { decodeState } from '../src/persistence.ts'
import { identifier, object, validAction } from './lan-actions.js'

const MAX_BODY_BYTES = 5 * 1024 * 1024
const HEARTBEAT_MS = 15_000
const RECENT_REQUEST_LIMIT = 512

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Send the request as JSON.')
  }
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) reject(new RequestError(413, 'Payload too large.'))
      else chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function parseJson(raw) {
  try {
    return JSON.parse(raw)
  } catch {
    throw new RequestError(400, 'Invalid JSON.')
  }
}

function loadSaved(filename) {
  if (!filename) return null
  try {
    const saved = JSON.parse(readFileSync(filename, 'utf8'))
    return { state: decodeState(saved.state), requests: new Set(saved.requests.filter(identifier).slice(-RECENT_REQUEST_LIMIT)) }
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new Error(`Could not load shared match data from ${filename}.`, { cause: error })
  }
}

/** Owns one match for every connected page, including pages opened on the server laptop. */
export function createRelay({ filename, now = Date.now } = {}) {
  const saved = loadSaved(filename)
  let state = saved?.state ?? createState(randomUUID(), now())
  let requests = saved?.requests ?? new Set()
  let hasSavedState = saved !== null
  let expiry
  const watchers = new Set()
  let serialized = JSON.stringify(state)

  const snapshot = () => JSON.stringify({ now: now(), state: serialized })
  const frame = () => `data: ${snapshot()}\n\n`

  function sendSnapshot(res) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(snapshot())
  }

  function scheduleExpiry() {
    clearTimeout(expiry)
    const { timer, teamTimers: { red, blue } } = state.current
    const at = now()
    const remaining = Math.min(...[timer, red, blue]
      .filter(clock => clock.status === 'running')
      .map(clock => remainingTime(clock, at)))
    if (!Number.isFinite(remaining)) return
    expiry = setTimeout(() => {
      try {
        finishTimers()
        scheduleExpiry()
      } catch (error) {
        console.error('Could not save the finished timer.', error)
        expiry = setTimeout(scheduleExpiry, 1000)
        expiry.unref?.()
      }
    }, remaining)
    expiry.unref?.()
  }

  function save(next, requestId) {
    const changed = next !== state
    if (!changed && !requestId) return
    const recent = requestId ? new Set([...requests, requestId].slice(-RECENT_REQUEST_LIMIT)) : requests
    const raw = changed ? JSON.stringify(next) : serialized
    if (filename) {
      try {
        mkdirSync(dirname(filename), { recursive: true })
        const temporary = `${filename}.tmp`
        writeFileSync(temporary, JSON.stringify({ state: raw, requests: [...recent] }), { mode: 0o600 })
        renameSync(temporary, filename)
      } catch {
        throw new RequestError(503, 'Could not save match data on the server. Check its storage and retry.')
      }
    }
    hasSavedState = true
    requests = recent
    if (!changed) return
    state = next
    serialized = raw
    scheduleExpiry()
    if (watchers.size) {
      const update = frame()
      watchers.forEach(watcher => watcher.write(update))
    }
  }

  function commit(next, at, updateId, requestId) {
    save(next === state ? state : { ...next, revision: state.revision + 1, updateId, updatedAt: at }, requestId)
  }

  function finishTimers() {
    const at = now()
    const finished = finishExpired(state, at)
    if (finished !== state) commit(finished, at, randomUUID())
  }

  function importLegacy(raw) {
    if (hasSavedState) return
    let legacy
    try {
      legacy = decodeState(raw)
    } catch {
      throw new RequestError(400, 'The saved browser match data could not be imported.')
    }
    if (legacy.revision === 0) return
    const at = now()
    const updateId = randomUUID()
    const imported = finishExpired({ ...legacy, generation: updateId, updateId, updatedAt: at }, at)
    save(imported)
  }

  function act(raw) {
    const command = parseJson(raw)
    if (!object(command) || !identifier(command.id) || command.id.length > 80 ||
      !identifier(command.generation) || !validAction(command.action)) {
      throw new RequestError(400, 'Invalid match action.')
    }
    if (command.generation !== state.generation) {
      throw new RequestError(409, 'The shared match data changed. Review the current match and try again.')
    }
    if (requests.has(command.id)) return
    const at = now()
    const updateId = randomUUID()
    const reconciled = finishExpired(state, at)
    let next
    try {
      next = applyAction(reconciled, command.action, at, updateId)
    } catch (error) {
      if (reconciled !== state) commit(reconciled, at, updateId)
      throw error
    }
    commit(next, at, updateId, command.id)
  }

  function watch(res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    })
    res.write(`retry: 2000\n\n${frame()}`)
    watchers.add(res)
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS)
    heartbeat.unref?.()
    res.once('close', () => {
      clearInterval(heartbeat)
      watchers.delete(res)
    })
  }

  async function handle(req, res, path) {
    try {
      if (path === '/api/actions') act(await readBody(req))
      else if (req.method === 'POST') importLegacy(await readBody(req))
      finishTimers()
      if (path === '/api/events') watch(res)
      else sendSnapshot(res)
    } catch (error) {
      const status = error instanceof RequestError ? error.status : error instanceof ActionError ? 409 : 500
      if (status === 500) console.error('Match request failed.', error)
      const message = status === 500 ? 'The shared match request failed.' : error.message
      res.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(message)
    }
  }

  scheduleExpiry()
  return function relay(req, res, next) {
    const path = (req.url ?? '').split('?')[0]
    const get = req.method === 'GET' && (path === '/api/events' || path === '/api/state')
    const post = req.method === 'POST' && (path === '/api/actions' || path === '/api/state')
    if (get || post) return void handle(req, res, path)
    next()
  }
}

export function lanRelay() {
  const install = server => {
    server.middlewares.use(createRelay({ filename: resolve('data/lan-state.json') }))
  }
  return { name: 'lan-relay', configureServer: install, configurePreviewServer: install }
}
