import { leaderboardEntries, TEAMS, TEAM_LABELS } from './domain.ts'
import type { AppState } from './domain.ts'
import { EventLogo } from './branding.tsx'
import { MatchClock, number } from './ui.tsx'

export function DisplayPage({ state }: { state: AppState }) {
  const entries = leaderboardEntries(state)
  const logoVariant = state.theme === 'light' || state.theme === 'light-offbrand' ? 'black' : 'white'
  return (
    <main className="page display-page" id="main" aria-label="Live scoreboard">
      <div className="display-grid">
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
                <output className="score-value" aria-label={`${TEAM_LABELS[team]} score`}>
                  {number.format(state.current.scores[team])}
                </output>
              </div>
            ))}
          </div>
        </section>
        <section className="panel leaderboard" aria-labelledby="leaderboard-heading">
          <div className="section-heading">
            <h2 id="leaderboard-heading">Leaderboard</h2>
            <span className="muted">Top {number.format(state.leaderboard.limit)}</span>
          </div>
          {entries.length ? (
            <ol className="leaderboard-list" role="list">
              {entries.map(({ matchId, team, name, score }, index) => (
                <li key={`${matchId}-${team}`}>
                  <span className="leaderboard-rank">{index + 1}</span>
                  <span className={`leaderboard-name ${team}`}>{name}</span>
                  <strong>{number.format(score)}</strong>
                </li>
              ))}
            </ol>
          ) : <p className="leaderboard-empty muted">Scores appear here when they’re added after a match.</p>}
        </section>
      </div>
    </main>
  )
}
