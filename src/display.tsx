import { useEffect, useState } from 'react'
import { TEAMS, TEAM_LABELS } from './domain.ts'
import type { AppState } from './domain.ts'
import { EventLogo } from './branding.tsx'
import { LeaderboardBoard } from './leaderboard-board.tsx'
import { MatchSoundControl } from './match-sound-control.tsx'
import { MatchClock, number } from './ui.tsx'

const DISPLAY_TICK_MS = 1000

type WebkitDocument = Document & { webkitFullscreenElement?: Element | null }
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void }

const isFullscreen = () => Boolean(document.fullscreenElement ?? (document as WebkitDocument).webkitFullscreenElement)

/** Re-renders periodically so time-based leaderboard periods roll over on their own. */
function useNow(interval: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), interval)
    return () => window.clearInterval(id)
  }, [interval])
  return now
}

function useFullscreen() {
  const [active, setActive] = useState(isFullscreen)
  useEffect(() => {
    const update = () => setActive(isFullscreen())
    document.addEventListener('fullscreenchange', update)
    document.addEventListener('webkitfullscreenchange', update)
    return () => {
      document.removeEventListener('fullscreenchange', update)
      document.removeEventListener('webkitfullscreenchange', update)
    }
  }, [])
  return active
}

function enterFullscreen() {
  const root = document.documentElement as WebkitElement
  if (root.requestFullscreen) void root.requestFullscreen().catch(() => {})
  else root.webkitRequestFullscreen?.()
}

const DISPLAY_SOUND_LABELS = { off: '🔇 Unmute sound', enabling: 'Setting up sound…', on: '🔊 Mute sound' }

/**
 * Sound and full-screen buttons, shown only while not full screen. The bar is hidden rather than removed
 * in full screen so the sound keeps playing.
 */
function DisplayControls({ state }: { state: AppState }) {
  const fullscreen = useFullscreen()
  return (
    <div className="display-controls" hidden={fullscreen}>
      <MatchSoundControl state={state} disabled={false} exclusive={false} labels={DISPLAY_SOUND_LABELS} className="button small" />
      <button className="button small" type="button" onClick={enterFullscreen} title="Full screen (press Esc to exit)">
        ⛶ Full screen
      </button>
    </div>
  )
}

function LiveMatch({ state, logoVariant }: { state: AppState; logoVariant: 'black' | 'white' }) {
  return (
    <section className="field panel" aria-label="Live match">
      <div className="display-clock">
        <EventLogo mark="ftc" variant={logoVariant} />
        <MatchClock match={state.current} spectator />
        <EventLogo mark="mtr" variant={logoVariant} />
      </div>
      <div className="display-scores">
        {TEAMS.map(team => (
          <div className={`field-team ${team}`} key={team}>
            <h2>{TEAM_LABELS[team]}</h2>
            {state.current.names[team].trim() && <p className="field-team-name">{state.current.names[team]}</p>}
            <output className="score-value" aria-label={`${TEAM_LABELS[team]} score`}>
              {number.format(state.current.scores[team])}
            </output>
          </div>
        ))}
      </div>
    </section>
  )
}

export function DisplayPage({ state }: { state: AppState }) {
  const now = useNow(DISPLAY_TICK_MS)
  const logoVariant = state.theme === 'light' || state.theme === 'light-offbrand' ? 'black' : 'white'
  const layout = state.displayLayout
  return (
    <main className="page display-page" id="main" aria-label="Live scoreboard">
      <DisplayControls state={state} />
      <div className="display-grid" data-layout={layout}>
        {layout !== 'leaderboard' && <LiveMatch state={state} logoVariant={logoVariant} />}
        {layout !== 'match' && <LeaderboardBoard state={state} now={now} />}
      </div>
    </main>
  )
}
