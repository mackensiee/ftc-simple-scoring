import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  DISPLAY_LAYOUT_LABELS, DISPLAY_LAYOUTS, LEADERBOARD_VIEW_LABELS, LEADERBOARD_VIEWS, MAX_TEAM_NAME_LENGTH, SCORING_ACTIONS, SCORING_LABELS,
  TEAMS, TEAM_LABELS,
} from './domain.ts'
import type { Action, AppState, CompletedMatch, CurrentMatch, Team, TimerCommand } from './domain.ts'
import { MatchSoundControl } from './match-sound-control.tsx'
import { Confirm, MatchClock, number, PageHeading, TeamClock } from './ui.tsx'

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
const timerLabels = { start: 'Start', pause: 'Pause', resume: 'Resume' }

function TeamTimerControls({ team, match, duration, disabled, run }: {
  team: Team
  match: CurrentMatch
  duration: number
  disabled: boolean
  run: ScoringProps['run']
}) {
  const timer = match.teamTimers[team]
  const label = `${TEAM_LABELS[team]} Timer`
  const action = timer.status === 'ready' ? 'start' : timer.status === 'running' ? 'pause' : timer.status === 'paused' ? 'resume' : null
  const control = (command: TimerCommand) => run({ type: 'teamTimer', matchId: match.id, team, command })

  return (
    <div className="team-timer-controls" role="group" aria-label={`${label} controls`}>
      <TeamClock team={team} timer={timer} duration={duration} />
      <div className="control-buttons">
        {action && <button className="button primary small" type="button" onClick={() => control(action)} disabled={disabled}>{timerLabels[action]} {label}</button>}
        {timer.status !== 'ready' && <button className="button small" type="button" onClick={() => control('reset')} disabled={disabled}>Reset {label}</button>}
      </div>
    </div>
  )
}

/**
 * Team name or member usernames for this match. Saved when the field loses focus or Enter is pressed, so typing
 * doesn't send an update per keystroke. On submit, named teams go straight onto the leaderboard.
 */
function TeamNameField({ matchId, team, saved, disabled, run }: {
  matchId: string
  team: Team
  saved: string
  disabled: boolean
  run: ScoringProps['run']
}) {
  const [draft, setDraft] = useState(saved)
  const [editing, setEditing] = useState(false)
  const value = editing ? draft : saved

  function commit() {
    setEditing(false)
    if (draft !== saved) run({ type: 'setTeamName', matchId, team, name: draft })
  }

  return (
    <label className="field-label team-name-field">
      <span>{TEAM_LABELS[team]} team / members</span>
      <input
        value={value}
        maxLength={MAX_TEAM_NAME_LENGTH}
        placeholder="e.g. Team 1234 or Alex, Sam"
        disabled={disabled}
        onFocus={() => { setDraft(saved); setEditing(true) }}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
      />
    </label>
  )
}

/** A labelled row of toggle buttons where exactly one option is selected. */
function ChoiceRow<T extends string>({ id, label, options, labels, selected, disabled, onSelect, note }: {
  id: string
  label: string
  options: readonly T[]
  labels: Record<T, string>
  selected: T
  disabled: boolean
  onSelect: (option: T) => void
  note?: string
}) {
  return (
    <div className="choice-row" role="group" aria-labelledby={`${id}-label`}>
      <span className="field-label" id={`${id}-label`}>{label}</span>
      <div className="control-buttons">
        {options.map(option => (
          <button
            key={option}
            className={`button ${selected === option ? 'primary' : ''}`}
            type="button"
            aria-pressed={selected === option}
            onClick={() => onSelect(option)}
            disabled={disabled}
          >
            {labels[option]}
          </button>
        ))}
      </div>
      {note && <p className="muted">{note}</p>}
    </div>
  )
}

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
  const [skipTarget, setSkipTarget] = useState<string | null>(null)
  const match = state.current
  const matchId = match.id
  const status = match.timer.status
  const record = match.submitted ? state.history.find(item => item.id === matchId) : undefined
  const excluded = record && state.leaderboard.excludedMatchIds.includes(record.id)
  const timerAction = status === 'ready' ? 'start' : status === 'running' ? 'pause' : status === 'paused' ? 'resume' : null

  const awaitingSubmit = status === 'finished' && !match.submitted

  function requestReset() {
    if (match.scores.red || match.scores.blue) setResetTarget(matchId)
    else run({ type: 'reset', matchId, confirmed: false })
  }

  // Moving on without submitting discards the match, so confirm first.
  function requestNext() {
    if (awaitingSubmit) setSkipTarget(matchId)
    else run({ type: 'next', matchId })
  }

  return (
    <main className="page" id="main">
      <PageHeading title="Match scoring">
        <div className="control-buttons">
          <a className="button" href="/display" target="_blank" rel="noopener">Open live display</a>
          <a className="button" href="/display-timer" target="_blank" rel="noopener">Open Display Timer</a>
        </div>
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
            <TeamTimerControls team={team} match={match} duration={state.matchDuration} disabled={disabled} run={run} />
          </div>
        ))}
        <section className="panel timer-panel" aria-label="Match clock">
          <h2>Match clock</h2>
          <MatchClock match={match} duration={state.matchDuration} />
          {timerAction && <button className="button primary timer-action" type="button" onClick={() => run({ type: timerAction, matchId })} disabled={disabled}>{timerLabels[timerAction]} Match</button>}
        </section>
      </section>
      <section className="panel match-controls" aria-labelledby="match-controls">
        <h2 id="match-controls">Match controls</h2>
        <div className="control-buttons">
          <MatchSoundControl state={state} disabled={disabled} exclusive={Boolean(navigator.locks)} />
          <button className="button" type="button" onClick={requestReset} disabled={disabled}>Reset Match</button>
          <button className={`button ${awaitingSubmit ? 'primary' : ''}`} type="button" onClick={() => run({ type: 'submit', matchId })} disabled={disabled || !awaitingSubmit}>Submit Match</button>
          <button className={`button ${match.submitted ? 'primary' : ''}`} type="button" onClick={requestNext} disabled={disabled || status !== 'finished'}>Start Next Match</button>
        </div>
        <ChoiceRow
          id="display-layout"
          label="Display screen"
          options={DISPLAY_LAYOUTS}
          labels={DISPLAY_LAYOUT_LABELS}
          selected={state.displayLayout}
          disabled={disabled}
          onSelect={layout => run({ type: 'setDisplayLayout', layout })}
        />
        <ChoiceRow
          id="leaderboard-view"
          label="Leaderboard"
          options={LEADERBOARD_VIEWS}
          labels={LEADERBOARD_VIEW_LABELS}
          selected={state.leaderboard.view}
          disabled={disabled}
          onSelect={view => run({ type: 'setLeaderboardView', view })}
          note="Rotation: today’s top 5 for 10 seconds, then the last 30 minutes with the top 3 pinned while everyone else scrolls past. Last 30 min resets at :00 and :30. Every score stays in match history."
        />
      </section>
      {awaitingSubmit && (
        <section className="panel publish-panel" aria-labelledby="after-match-heading">
          <div className="section-heading">
            <h2 id="after-match-heading">Match over: add team names</h2>
            <span className="muted">Named teams go on the leaderboard when you submit</span>
          </div>
          <div className="publish-grid">
            {TEAMS.map(team => (
              <div className={`publish-team ${team}`} key={team}>
                <h3>{TEAM_LABELS[team]} <span>{number.format(match.scores[team])} pts</span></h3>
                <TeamNameField key={`${matchId}-${team}`} matchId={matchId} team={team} saved={match.names[team]} disabled={disabled} run={run} />
              </div>
            ))}
          </div>
          <div className="control-buttons after-match-actions">
            <button className="button primary" type="button" onClick={() => run({ type: 'submit', matchId })} disabled={disabled}>Submit Match</button>
            <button className="button" type="button" onClick={requestNext} disabled={disabled}>Start Next Match without submitting</button>
          </div>
        </section>
      )}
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
          The current scores will return to zero and all timers to the full match time. Saved results stay in match history.
        </Confirm>
      )}
      {skipTarget && (
        <Confirm
          title="Start the next match without submitting?"
          confirmLabel="Don’t save this match"
          onClose={() => setSkipTarget(null)}
          onConfirm={() => dispatch({ type: 'next', matchId: skipTarget })}
        >
          This match ({number.format(match.scores.red)}–{number.format(match.scores.blue)}) won’t be saved to match history or the leaderboard.
        </Confirm>
      )}
    </main>
  )
}
