import { ActionError, createState } from './domain.ts'
import type { Action, AppState, Timer } from './domain.ts'
import { decodeState, readRaw, StorageProblem } from './persistence.ts'

type Snapshot = {
  state: AppState
  status: 'syncing' | 'synced' | 'error'
  problem: StorageProblem | null
  ready: boolean
}

type Frame = { now: number; state: string }

const offline = () => new StorageProblem('Connection to the shared match was lost. Reconnect and check the latest scores.')

/** Shift running timers so a device with a different clock counts down to the same deadlines. */
export function alignClock(state: AppState, hostNow: number, localNow: number): AppState {
  const { current } = state
  const offset = localNow - hostNow
  const align = (clock: Timer): Timer => clock.status === 'running' ? { ...clock, since: clock.since + offset } : clock
  const timer = align(current.timer)
  const red = align(current.teamTimers.red)
  const blue = align(current.teamTimers.blue)
  if (timer === current.timer && red === current.teamTimers.red && blue === current.teamTimers.blue) return state
  return { ...state, current: { ...current, timer, teamTimers: { red, blue } } }
}

function requestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function post(url: string, body: string, signal?: AbortSignal) {
  let response: Response
  try {
    response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal })
  } catch {
    throw offline()
  }
  if (response.ok) return response
  const message = await response.text()
  if (response.status === 409 || response.status === 400) throw new ActionError(message)
  throw new StorageProblem(message || 'The server could not save the shared match.')
}

async function importBrowserState(signal: AbortSignal) {
  let raw: string | null
  try {
    raw = readRaw()
    if (!raw || decodeState(raw).revision === 0) return
  } catch {
    return
  }
  await post('/api/state', raw, signal)
}

export function createMatchStore() {
  const listeners = new Set<() => void>()
  let state = createState('pending', 0)
  let snapshot: Snapshot = { state, status: 'syncing', problem: null, ready: false }
  let problem: StorageProblem | null = null
  let live = false
  let pending = 0
  let source: EventSource | null = null
  let connection: AbortController | null = null
  let queue = Promise.resolve()

  function notify() {
    snapshot = { state, status: problem ? 'error' : live && pending === 0 ? 'synced' : 'syncing', problem, ready: live }
    listeners.forEach(listener => listener())
  }

  function accept(frame: Frame) {
    if (!frame || !Number.isFinite(frame.now) || typeof frame.state !== 'string') {
      throw new StorageProblem('Received unreadable scores from the shared match.')
    }
    const next = decodeState(frame.state)
    if (next.generation === state.generation && next.revision < state.revision) return
    state = alignClock(next, frame.now, Date.now())
  }

  function disconnect() {
    connection?.abort()
    connection = null
    source?.close()
    source = null
    live = false
  }

  function fail(error: unknown) {
    problem = new StorageProblem(error instanceof Error ? error.message : 'The shared match could not synchronize.')
    notify()
  }

  async function retry() {
    disconnect()
    const attempt = new AbortController()
    connection = attempt
    problem = null
    notify()
    try {
      await importBrowserState(attempt.signal)
      if (connection !== attempt) return
      const events = new EventSource('/api/events')
      source = events
      events.onmessage = event => {
        if (source !== events) return
        try {
          accept(JSON.parse(event.data) as Frame)
          live = true
          problem = null
          notify()
        } catch (error) {
          live = false
          fail(error)
        }
      }
      events.onerror = () => {
        if (source !== events) return
        live = false
        fail(offline())
      }
    } catch (error) {
      if (connection === attempt) fail(error)
    }
  }

  function connect() {
    void retry()
    return disconnect
  }

  function dispatch(action: Action): Promise<void> {
    if (!live || problem) return Promise.reject(offline())
    const { generation } = state
    const body = JSON.stringify({ id: requestId(), generation, action })
    pending += 1
    notify()
    const write = queue.then(async () => {
      if (!live || problem) throw offline()
      if (generation !== state.generation) throw new ActionError('The shared match data changed. Review the current match and try again.')
      try {
        const response = await post('/api/actions', body)
        const frame = await response.json() as Frame
        if (generation === state.generation) accept(frame)
      } catch (error) {
        if (!(error instanceof ActionError)) fail(error)
        throw error
      }
    })
    queue = write.catch(() => {})
    return write.finally(() => {
      pending -= 1
      notify()
    })
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    connect,
    dispatch,
    retry,
  }
}
