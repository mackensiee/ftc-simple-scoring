import { ActionError, applyAction, createState, finishExpired, remainingTime } from './domain.ts'
import type { Action, AppState } from './domain.ts'
import { backUp, decodeState, readRaw, saveState, STORAGE_KEY, StorageProblem } from './persistence.ts'

type Snapshot = {
  state: AppState
  status: 'syncing' | 'synced' | 'error'
  problem: StorageProblem | null
  ready: boolean
}

type CommitNotice = { revision: number; generation: string; updateId: string; action: string }
const noWebLocks = new StorageProblem(
  'This browser cannot coordinate writes across tabs. Open the app in a browser with Web Locks support.',
)

export function createMatchStore() {
  const listeners = new Set<() => void>()
  let state = createState('pending', 0)
  let snapshot: Snapshot = { state, status: 'syncing', problem: null, ready: false }
  let problem: StorageProblem | null = null
  let pending = 0
  let ready = false
  let channel: BroadcastChannel | null = null
  let expiry: number | undefined

  function notify() {
    snapshot = { state, problem, ready, status: problem ? 'error' : ready && pending === 0 ? 'synced' : 'syncing' }
    listeners.forEach(listener => listener())
  }

  function scheduleExpiry() {
    window.clearTimeout(expiry)
    const { id, timer } = state.current
    if (timer.status !== 'running' || problem) return
    expiry = window.setTimeout(() => {
      void dispatch({ type: 'expire', matchId: id }).catch(() => {
        // Storage failures are exposed through the store's synchronization status.
      })
    }, remainingTime(timer, Date.now()))
  }

  function checkRevision(next: AppState) {
    if (ready && next.generation === state.generation &&
      (next.revision < state.revision || (next.revision === state.revision && next.updateId !== state.updateId))) {
      throw new StorageProblem('Saved data conflicts with a more recent update. Recover storage to keep the latest available state.', true)
    }
  }

  function accept(next: AppState) {
    checkRevision(next)
    const nextProblem = navigator.locks ? null : noWebLocks
    const changed = !ready || next.updateId !== state.updateId || problem !== nextProblem
    if (!changed) return
    state = next
    ready = true
    problem = nextProblem
    scheduleExpiry()
    notify()
  }

  function persist(next: AppState, action: string) {
    saveState(next)
    accept(next)
    const { revision, generation, updateId } = next
    try {
      channel?.postMessage({ revision, generation, updateId, action } satisfies CommitNotice)
    } catch {
      // Other tabs can still read the saved commit via the storage event.
    }
  }

  function storageFailure(error: unknown) {
    problem = error instanceof StorageProblem ? error : new StorageProblem('The app could not synchronize. Retry from this browser tab.')
    window.clearTimeout(expiry)
    notify()
    return problem
  }

  async function withWriteLock<T>(operation: () => T): Promise<T> {
    pending += 1
    notify()
    try {
      const locks = navigator.locks
      if (!locks) throw noWebLocks
      return await locks.request(STORAGE_KEY, operation)
    } catch (error) {
      if (error instanceof ActionError) throw error
      throw storageFailure(error)
    } finally {
      pending -= 1
      notify()
    }
  }

  function latest() {
    const raw = readRaw()
    if (raw !== null) {
      const next = decodeState(raw)
      checkRevision(next)
      return next
    }
    if (ready) throw new StorageProblem('Saved data is missing. Recover storage to keep the latest state available in this tab.', true)
    return null
  }

  function finishAndSave(next: AppState) {
    const now = Date.now()
    const finished = finishExpired(next, now)
    if (finished === next) {
      accept(next)
      scheduleExpiry()
    } else {
      persist({ ...finished, revision: next.revision + 1, updateId: crypto.randomUUID(), updatedAt: now }, 'expire')
    }
  }

  function retry() {
    return withWriteLock(() => {
      const saved = latest()
      if (saved) finishAndSave(saved)
      else persist(createState(crypto.randomUUID(), Date.now()), 'initialize')
    })
  }

  function recover() {
    return withWriteLock(() => {
      let saved: AppState | null
      try {
        saved = latest()
      } catch (error) {
        if (!(error instanceof StorageProblem) || !error.recoverable) throw error
        saved = null
      }
      if (saved) {
        finishAndSave(saved)
        return
      }
      const now = Date.now()
      const id = crypto.randomUUID()
      const raw = readRaw()
      if (raw !== null) backUp(raw, id)
      const recovered = ready ? { ...state, generation: id, revision: state.revision + 1, updateId: id, updatedAt: now } : createState(id, now)
      persist(finishExpired(recovered, now), 'recover')
    })
  }

  function dispatch(action: Action) {
    const updateId = crypto.randomUUID()
    const generation = state.generation
    return withWriteLock(() => {
      const saved = latest()
      if (!saved) throw new StorageProblem('Saved data is unavailable. Retry to reconnect.')
      accept(saved)
      if (generation !== saved.generation) throw new ActionError('Storage was recovered in another tab. Review the current state and try again.')
      const now = Date.now()
      const reconciled = finishExpired(saved, now)
      let next: AppState
      try {
        next = applyAction(reconciled, action, now, updateId)
      } catch (error) {
        if (reconciled !== saved) {
          persist({ ...reconciled, revision: saved.revision + 1, updateId, updatedAt: now }, 'expire')
        }
        throw error
      }
      if (next !== saved) persist({ ...next, revision: saved.revision + 1, updateId, updatedAt: now }, action.type)
      else if (action.type === 'expire') scheduleExpiry()
    })
  }

  function refresh() {
    try {
      const saved = latest()
      if (saved) {
        accept(saved)
        scheduleExpiry()
      }
    } catch (error) {
      storageFailure(error)
    }
  }

  function connect() {
    function receive(event: MessageEvent<Partial<CommitNotice>>) {
      const notice = event.data
      if (!notice || typeof notice.revision !== 'number') return
      if (ready && !problem && notice.generation === state.generation && notice.revision <= state.revision) return
      refresh()
    }
    function storageChanged(event: StorageEvent) {
      if (event.key === STORAGE_KEY || event.key === null) refresh()
    }
    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') refresh()
    }

    try {
      channel = new BroadcastChannel(STORAGE_KEY)
      channel.addEventListener('message', receive)
    } catch {
      channel = null
    }
    window.addEventListener('storage', storageChanged)
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    if (!navigator.locks) refresh()
    void retry().catch(error => {
      if (problem === null) storageFailure(error)
    })

    return () => {
      channel?.close()
      channel = null
      window.clearTimeout(expiry)
      window.removeEventListener('storage', storageChanged)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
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
    recover,
  }
}
