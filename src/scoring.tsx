import { useState } from 'react'
import type { FormEvent } from 'react'
import { SCORING_ACTIONS, SCORING_LABELS, TEAMS, TEAM_LABELS } from './domain.ts'
import type { Action, AppState, CompletedMatch, Team } from './domain.ts'
import { MatchSoundControl } from './match-sound-control.tsx'
import { Confirm, MatchClock, number, PageHeading } from './ui.tsx'

type ScoringProps = {
  state: AppState
  disabled: boolean
  dispatch: (action: Action) => Promise<void>
  run: (action: Action) => void
}

const scoreRows = [
  { type: 'score', verb: 'add', sign: '+', labels: SCORING_LABELS },
  { type: 'unscore', verb: 'remove', sign: '−', labels: { ball: 'Descore ball', hive: 'Descore tip' } },
] as const

function PublishPerformance({ record, team, disabled, run }: {
  record: CompletedMatch
  team: Team
  disabled: boolean
  run: ScoringProps['run']
}) {
  const [name, setName] = useState('')
  const label = TEAM_LABELS[team]

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    run({ type: 'publish', matchId: record.id, team, name })
  }

  return (
    <div className={`publish-team ${team}`}>
      <h3>{label} <span>{number.format(record.scores[team])} pts</span></h3>
      {record.included[team] ? (
        <p className="published">{record.names[team] ? `Added as ${record.names[team]}` : 'Name cleared in Admin'}</p>
      ) : (
        <form className="inline-form" onSubmit={publish}>
          <label className="field-label">
            <span>{label} name</span>
            <input value={name} onChange={event => setName(event.target.value)} placeholder="Enter team name" required disabled={disabled} />
          </label>
          <button className="button" type="submit" disabled={disabled || !name.trim()}>Add to Leaderboard</button>
        </form>
      )}
    </div>
  )
}

export function ScoringPage({ state, disabled, dispatch, run }: ScoringProps) {
  const [resetTarget, setResetTarget] = useState<string | null>(null)
  const match = state.current
  const matchId = match.id
  const status = match.timer.status
  const record = match.submitted ? state.history.find(item => item.id === matchId) : undefined
  const excluded = record && state.leaderboard.excludedMatchIds.includes(record.id)
  const timerAction = status === 'ready' ? 'start' : status === 'running' ? 'pause' : status === 'paused' ? 'resume' : null
  const timerLabel = { start: 'Start Match', pause: 'Pause Match', resume: 'Resume Match' }

  function requestReset() {
    if (match.scores.red || match.scores.blue) setResetTarget(matchId)
    else run({ type: 'reset', matchId, confirmed: false })
  }

  return (
    <main className="page" id="main">
      <PageHeading title="Match scoring">
        <a className="button" href="/display" target="_blank" rel="noopener">Open live display</a>
      </PageHeading>
      <section className="scoring-grid" aria-label="Scoring and match timer">
        {TEAMS.map(team => (
          <div className={`scoring-team panel ${team}`} key={team}>
            <h2>{TEAM_LABELS[team]}</h2>
            <output className="score-value" aria-label={`${TEAM_LABELS[team]} score`}>{number.format(match.scores[team])}</output>
            <div className="score-actions">
              {scoreRows.map(({ type, verb, sign, labels }) => (
                <div className="score-action-row" role="group" aria-label={`${verb === 'add' ? 'Add' : 'Remove'} points for ${TEAM_LABELS[team]}`} key={type}>
                  {SCORING_ACTIONS.map(kind => {
                    const points = state.scoring[kind]
                    const label = labels[kind]
                    const pointLabel = points === 1 ? 'point' : 'points'
                    const descore = type === 'unscore'
                    return (
                      <button
                        className={descore ? 'score-button score-remove' : 'score-button score-add'}
                        type="button"
                        key={kind}
                        aria-label={`${label} for ${TEAM_LABELS[team]}, ${verb} ${points} ${pointLabel}`}
                        onClick={() => run({ type, matchId, team, kind })}
                        disabled={disabled || (descore && (points === 0 || match.scores[team] < points))}
                      >
                        <span className="point-value">{sign}{number.format(points)}</span><span>{label}</span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        ))}
        <section className="panel timer-panel" aria-label="Match clock">
          <h2>Match clock</h2>
          <MatchClock match={match} />
          {timerAction && <button className="button primary timer-action" type="button" onClick={() => run({ type: timerAction, matchId })} disabled={disabled}>{timerLabel[timerAction]}</button>}
        </section>
      </section>
      <section className="panel match-controls" aria-labelledby="match-controls">
        <h2 id="match-controls">Match controls</h2>
        <div className="control-buttons">
          <MatchSoundControl state={state} disabled={disabled} />
          <button className="button" type="button" onClick={requestReset} disabled={disabled}>Reset Match</button>
          <button className={`button ${status === 'finished' && !match.submitted ? 'primary' : ''}`} type="button" onClick={() => run({ type: 'submit', matchId })} disabled={disabled || status !== 'finished' || match.submitted}>Submit Match</button>
          <button className={`button ${match.submitted ? 'primary' : ''}`} type="button" onClick={() => run({ type: 'next', matchId })} disabled={disabled || !match.submitted}>Start Next Match</button>
        </div>
      </section>
      {record && (
        <section className="panel publish-panel" aria-labelledby="publish-heading">
          <div className="section-heading"><h2 id="publish-heading">Add scores to the leaderboard</h2><span className="muted">Optional</span></div>
          {excluded ? (
            <p className="muted">The leaderboard was cleared. Restore this match in <a href="/admin">Admin</a> to add its scores.</p>
          ) : (
            <div className="publish-grid" key={record.id}>
              {TEAMS.map(team => <PublishPerformance key={team} record={record} team={team} disabled={disabled} run={run} />)}
            </div>
          )}
        </section>
      )}
      {resetTarget && (
        <Confirm
          title="Reset this match?"
          confirmLabel="Reset Match"
          onClose={() => setResetTarget(null)}
          onConfirm={() => dispatch({ type: 'reset', matchId: resetTarget, confirmed: true })}
        >
          The current scores will return to zero and the clock to 02:00. Saved results stay in match history.
        </Confirm>
      )}
    </main>
  )
}
