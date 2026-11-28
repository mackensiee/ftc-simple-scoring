import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { AdminPage } from './admin.tsx'
import { EventLogo } from './branding.tsx'
import { DisplayPage } from './display.tsx'
import type { Action } from './domain.ts'
import { createRemoteStore, isHostLaptop, publishToNetwork } from './lan-sync.ts'
import { createMatchStore } from './match-store.ts'
import { ScoringPage } from './scoring.tsx'
import { Confirm } from './ui.tsx'
import './theme.css'
import './styles.css'

const isHost = isHostLaptop(window.location.hostname)
const store = isHost ? createMatchStore() : createRemoteStore()
if (isHost) publishToNetwork(store.getSnapshot, store.subscribe)
const pages = [
  { route: '/display', label: 'Display' },
  { route: '/scoring', label: 'Scoring' },
  { route: '/admin', label: 'Admin' },
] as const
const page = pages.find(item => item.route === window.location.pathname.replace(/\/$/, '')) ?? pages[1]
document.title = `${page.label} · FTC Score Tracker`
document.documentElement.dataset.page = page.route.slice(1)

const statusLabels = { synced: 'Synced', syncing: 'Synchronizing', error: 'Sync Error' }

function App() {
  const { state, problem, status, ready } = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [error, setError] = useState('')
  const [showRecovery, setShowRecovery] = useState(false)
  useEffect(store.connect, [])
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = state.theme
  }, [state.theme])

  function perform(operation: () => Promise<void>) {
    setError('')
    void operation().catch(error => setError(error instanceof Error ? error.message : 'The change could not be saved.'))
  }

  const run = (action: Action) => perform(() => store.dispatch(action))
  const controls = { state, disabled: !ready || status === 'error', dispatch: store.dispatch, run }
  const headerLogoVariant = state.theme === 'dark' || state.theme === 'dark-offbrand' ? 'white' : 'black'

  if (page.route === '/display') return <DisplayPage state={state} />

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="header-inner">
          <div className="header-logos">
            <EventLogo mark="ftc" variant={headerLogoVariant} />
            <EventLogo mark="mtr" variant={headerLogoVariant} />
          </div>
          <nav aria-label="Main navigation">
            {pages.map(item => <a key={item.route} href={item.route} aria-current={item === page ? 'page' : undefined}>{item.label}</a>)}
          </nav>
          <span className={`sync-status ${status}`} role="status"><i aria-hidden="true" />{statusLabels[status]}</span>
        </div>
      </header>
      {problem && (
        <div className="page notice-wrap">
          <div className="notice" role="alert">
            <p>{problem.message}</p>
            <div className="notice-actions">
              <button className="button" type="button" onClick={() => perform(store.retry)}>Retry sync</button>
              {problem.recoverable && <button className="button" type="button" onClick={() => setShowRecovery(true)}>Recover storage</button>}
            </div>
          </div>
        </div>
      )}
      {error && !problem && (
        <div className="page notice-wrap">
          <div className="notice" role="alert"><p>{error}</p><button className="button" type="button" onClick={() => setError('')}>Dismiss</button></div>
        </div>
      )}
      {page.route === '/admin' ? <AdminPage {...controls} /> : <ScoringPage {...controls} />}
      {showRecovery && (
        <Confirm
          title="Recover browser storage?"
          confirmLabel="Recover storage"
          onClose={() => setShowRecovery(false)}
          onConfirm={async () => { await store.recover(); setError('') }}
        >
          The app keeps a copy of unreadable data and uses the last good state available in this tab. If no good state is available, it starts with an empty match history.
        </Confirm>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
