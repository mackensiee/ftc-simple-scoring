import { createState } from './domain.ts'
import type { AppState } from './domain.ts'
import { decodeState, StorageProblem } from './persistence.ts'

const HOST_NAMES = new Set(['127.0.0.1', 'localhost', '[::1]'])
const REPUBLISH_MS = 3000

type Snapshot = {
  state: AppState
  status: 'syncing' | 'synced' | 'error'
  problem: StorageProblem | null
  ready: boolean
}

type Frame = { now: number; state: string | null }

export function isHostLaptop(hostname: string): boolean {
  return HOST_NAMES.has(hostname)
}

/** Shift a running timer so a device with a different clock counts down to the same deadline. */
export function alignClock(state: AppState, hostNow: number, localNow: number): AppState {
  const { timer } = state.current
  if (timer.status !== 'running') return state
  const since = timer.since + (localNow - hostNow)
  return { ...state, current: { ...state.current, timer: { ...timer, since } } }
}

/** Mirrors the host laptop's state onto another device. Read-only. */
export function createRemoteStore(eventsUrl = '/api/events') {
  const listeners = new Set<() => void>()
  let snapshot: Snapshot = { state: createState('pending', 0), status: 'syncing', problem: null, ready: false }
  const readOnly = () => Promise.reject(new Error('Scoring runs on the host laptop. This device shows the live display only.'))

  function set(next: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...next }
    listeners.forEach(listener => listener())
  }

  function receive(data: string) {
    let frame: Frame
    try {
      frame = JSON.parse(data)
    } catch {
      return
    }
    if (typeof frame.now !== 'number' || typeof frame.state !== 'string') return
    try {
      const state = alignClock(decodeState(frame.state), frame.now, Date.now())
      set({ state, status: 'synced', problem: null, ready: true })
    } catch (error) {
      const problem = error instanceof StorageProblem ? error : new StorageProblem('Received unreadable scores from the host laptop.')
      set({ status: 'error', problem })
    }
  }

  function connect() {
    const source = new EventSource(eventsUrl)
    source.onmessage = event => receive(event.data)
    source.onerror = () => set({ status: 'syncing' })
    return () => source.close()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    connect,
    dispatch: readOnly,
    retry: () => Promise.resolve(),
    recover: readOnly,
  }
}

/** Sends the host laptop's state to the local relay whenever it changes, plus periodically so a restarted server catches up. */
export function publishToNetwork(getState: () => { state: AppState; ready: boolean }, subscribe: (listener: () => void) => () => void, url = '/api/state') {
  let lastSent = ''
  function send(force = false) {
    const { state, ready } = getState()
    if (!ready) return
    const body = JSON.stringify(state)
    if (!force && body === lastSent) return
    lastSent = body
    void fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {
      lastSent = '' // Retry on the next tick if the server was unreachable.
    })
  }
  const unsubscribe = subscribe(() => send())
  const interval = setInterval(() => send(true), REPUBLISH_MS)
  send()
  return () => {
    unsubscribe()
    clearInterval(interval)
  }
}
