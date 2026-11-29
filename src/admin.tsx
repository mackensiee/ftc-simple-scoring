import { useState } from 'react'
import type { FormEvent } from 'react'
import { MAX_MATCH_DURATION, SCORING_ACTIONS, SCORING_LABELS, TEAMS, TEAM_LABELS, THEMES, validScore } from './domain.ts'
import type { Action, AppState, CompletedMatch, ScoringPoints } from './domain.ts'
import { downloadMatchHistory } from './export.ts'
import { Confirm, dateTime, Modal, number, PageHeading, TeamTag, timeText } from './ui.tsx'

type AdminProps = {
  state: AppState
  disabled: boolean
  dispatch: (action: Action) => Promise<void>
  run: (action: Action) => void
}

const themeLabels = {
  dark: 'Dark',
  'dark-offbrand': 'Dark (offbrand)',
  navy: 'Navy',
  light: 'Light',
  'light-offbrand': 'Light (offbrand)',
}

type Selection =
  | { kind: 'view' | 'edit' | 'delete'; match: CompletedMatch }
  | { kind: 'deleteAll'; matchIds: string[] }
  | { kind: 'clear' }

function entryStatus(record: CompletedMatch, team: 'red' | 'blue', excluded: boolean) {
  if (!record.included[team]) return 'Score saved'
  if (excluded) return 'Excluded from leaderboard'
  return record.names[team].trim() ? 'Added to leaderboard' : 'Leaderboard name missing'
}

function MatchDetails({ match, excluded, onClose, onEdit, disabled }: {
  match: CompletedMatch
  excluded: boolean
  onClose: () => void
  onEdit: () => void
  disabled: boolean
}) {
  return (
    <Modal title="Match details" onClose={onClose}>
      <div className="detail-result"><TeamTag team={match.result} /></div>
      <div className="detail-scores">
        {TEAMS.map(team => (
          <div className={`detail-team ${team}`} key={team}>
            <h3>{TEAM_LABELS[team]}</h3>
            {match.names[team] && <p>{match.names[team]}</p>}
            <strong>{number.format(match.scores[team])}</strong>
            <p className="muted">{entryStatus(match, team, excluded)}</p>
          </div>
        ))}
      </div>
      <dl className="match-metadata">
        <div><dt>Match ID</dt><dd><code>{match.id}</code></dd></div>
        <div><dt>Finished</dt><dd>{dateTime.format(match.finishedAt)}</dd></div>
        <div><dt>Submitted</dt><dd>{dateTime.format(match.submittedAt)}</dd></div>
        <div><dt>Duration</dt><dd>{timeText(match.duration / 1000)}</dd></div>
      </dl>
      <div className="modal-actions">
        <button className="button" type="button" onClick={onEdit} disabled={disabled}>Edit result</button>
        <button className="button primary" type="button" onClick={onClose}>Done</button>
      </div>
    </Modal>
  )
}

function EditMatch({ match, dispatch, disabled, onClose }: {
  match: CompletedMatch
  dispatch: AdminProps['dispatch']
  disabled: boolean
  onClose: () => void
}) {
  const [names, setNames] = useState(match.names)
  const [scores, setScores] = useState({ red: String(match.scores.red), blue: String(match.scores.blue) })
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const numeric = { red: Number(scores.red), blue: Number(scores.blue) }
    if (!TEAMS.every(team => /^\d+$/.test(scores[team]) && validScore(numeric[team]))) {
      setError('Use nonnegative whole numbers for scores.')
      return
    }
    setWorking(true)
    setError('')
    try {
      await dispatch({ type: 'edit', id: match.id, revision: match.revision, names, scores: numeric })
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The result could not be saved.')
      setWorking(false)
    }
  }

  return (
    <Modal title="Edit match result" onClose={working ? () => {} : onClose}>
      <form onSubmit={event => void save(event)}>
        <div className="detail-scores">
          {TEAMS.map(team => (
            <fieldset className={`edit-team ${team}`} key={team} disabled={working || disabled}>
              <legend>{TEAM_LABELS[team]}</legend>
              <label className="field-label">
                <span>{TEAM_LABELS[team]} name</span>
                <input value={names[team]} onChange={event => setNames({ ...names, [team]: event.target.value })} />
              </label>
              <label className="field-label">
                <span>{TEAM_LABELS[team]} score</span>
                <input inputMode="numeric" value={scores[team]} onChange={event => setScores({ ...scores, [team]: event.target.value })} required />
              </label>
            </fieldset>
          ))}
        </div>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button className="button" type="button" onClick={onClose} disabled={working}>Cancel</button>
          <button className="button primary" type="submit" disabled={working || disabled}>Save changes</button>
        </div>
      </form>
    </Modal>
  )
}

function LeaderboardLimit({ current, disabled, run }: { current: number; disabled: boolean; run: AdminProps['run'] }) {
  const [limit, setLimit] = useState(String(current))
  return (
    <form className="limit-form inline-form" onSubmit={event => {
      event.preventDefault()
      run({ type: 'setLimit', limit: Number(limit) })
    }}>
      <label className="field-label"><span>Top entries</span><input type="number" min="1" step="1" required value={limit} onChange={event => setLimit(event.target.value)} disabled={disabled} /></label>
      <button className="button" type="submit" disabled={disabled || Number(limit) === current}>Save limit</button>
    </form>
  )
}

function ScoringSettings({ scoring, disabled, run }: { scoring: ScoringPoints; disabled: boolean; run: AdminProps['run'] }) {
  const [values, setValues] = useState({ ball: String(scoring.ball), hive: String(scoring.hive) })
  const changed = SCORING_ACTIONS.some(kind => Number(values[kind]) !== scoring[kind])

  return (
    <form className="settings-actions settings-value-form" onSubmit={event => {
      event.preventDefault()
      const points: Partial<ScoringPoints> = {}
      for (const kind of SCORING_ACTIONS) {
        const value = Number(values[kind])
        if (value !== scoring[kind]) points[kind] = value
      }
      run({ type: 'setScoring', points })
    }}>
      {SCORING_ACTIONS.map(kind => (
        <label className="field-label" key={kind}>
          <span>{SCORING_LABELS[kind]}</span>
          <input type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="1" required value={values[kind]} onChange={event => setValues({ ...values, [kind]: event.target.value })} disabled={disabled} />
        </label>
      ))}
      <button className="button" type="submit" disabled={disabled || !changed}>Save points</button>
    </form>
  )
}

function TimerDurationSettings({ duration, disabled, run }: { duration: number; disabled: boolean; run: AdminProps['run'] }) {
  const [seconds, setSeconds] = useState(String(duration / 1000))
  const value = Number(seconds) * 1000
  return (
    <form className="settings-actions settings-value-form" onSubmit={event => {
      event.preventDefault()
      run({ type: 'setMatchDuration', duration: value })
    }}>
      <label className="field-label">
        <span>Seconds</span>
        <input type="number" min="1" max={MAX_MATCH_DURATION / 1000} step="1" required value={seconds} onChange={event => setSeconds(event.target.value)} disabled={disabled} />
      </label>
      <button className="button" type="submit" disabled={disabled || duration === value}>Save duration</button>
    </form>
  )
}

export function AdminPage({ state, disabled, dispatch, run }: AdminProps) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const close = () => setSelection(null)
  const excluded = new Set(state.leaderboard.excludedMatchIds)
  const viewed = selection?.kind === 'view' ? state.history.find(record => record.id === selection.match.id) ?? selection.match : null
  return (
    <main className="page" id="main">
      <PageHeading title="Match admin" />
      <section className="panel settings-panel" aria-labelledby="theme-settings">
        <h2 id="theme-settings">Appearance</h2>
        <fieldset className="theme-options" aria-labelledby="theme-settings" disabled={disabled}>
          {THEMES.map(theme => (
            <label className="theme-option" key={theme}>
              <input type="radio" name="theme" checked={state.theme === theme} onChange={() => run({ type: 'setTheme', theme })} />
              {themeLabels[theme]}
            </label>
          ))}
        </fieldset>
      </section>
      <section className="panel settings-panel" aria-labelledby="scoring-settings">
        <h2 id="scoring-settings">Points per action</h2>
        <ScoringSettings key={`${state.scoring.ball}:${state.scoring.hive}`} scoring={state.scoring} disabled={disabled} run={run} />
      </section>
      <section className="panel settings-panel" aria-labelledby="timer-settings">
        <div>
          <h2 id="timer-settings">Timer duration</h2>
          <p className="muted">Starting time for the match clock and both team timers.</p>
        </div>
        <TimerDurationSettings key={state.matchDuration} duration={state.matchDuration} disabled={disabled} run={run} />
      </section>
      <section className="panel settings-panel" aria-labelledby="leaderboard-settings">
        <h2 id="leaderboard-settings">Leaderboard settings</h2>
        <div className="settings-actions">
          <LeaderboardLimit key={state.leaderboard.limit} current={state.leaderboard.limit} disabled={disabled} run={run} />
          <button className="button danger-quiet" type="button" onClick={() => setSelection({ kind: 'clear' })} disabled={disabled || !state.history.length || state.history.every(match => excluded.has(match.id))}>Clear leaderboard</button>
        </div>
      </section>
      <section className="panel history-panel" aria-labelledby="history-heading">
        <div className="section-heading">
          <h2 id="history-heading">Match history</h2>
          <div className="history-actions">
            <span className="muted">{number.format(state.history.length)} {state.history.length === 1 ? 'match' : 'matches'}</span>
            <button className="button" type="button" onClick={() => downloadMatchHistory(state.history)}>Export CSV</button>
            <button
              className="button danger-quiet"
              type="button"
              onClick={() => setSelection({ kind: 'deleteAll', matchIds: state.history.map(match => match.id) })}
              disabled={disabled || !state.history.length}
            >
              Delete all matches
            </button>
          </div>
        </div>
        {state.history.length ? (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Scrollable match history">
            <table>
              <thead><tr>
                <th scope="col">Match ID</th><th scope="col">Finished</th><th scope="col">Red Team</th><th scope="col">Blue Team</th><th scope="col">Winner</th><th scope="col">Total</th><th scope="col">Actions</th>
              </tr></thead>
              <tbody>
                {state.history.map(match => (
                  <tr key={match.id}>
                    <td><code title={match.id}>{match.id.slice(0, 8)}</code></td>
                    <td><time dateTime={new Date(match.finishedAt).toISOString()}>{dateTime.format(match.finishedAt)}</time></td>
                    {TEAMS.map(team => (
                      <td className={`history-team ${team}`} key={team}>
                        <strong>{number.format(match.scores[team])}</strong>
                        <span>{match.names[team] || 'Unnamed'}</span>
                      </td>
                    ))}
                    <td><TeamTag team={match.result} /></td>
                    <td>{number.format(BigInt(match.scores.red) + BigInt(match.scores.blue))}</td>
                    <td>
                      <div className="row-actions">
                        <button className="button small" type="button" onClick={() => setSelection({ kind: 'view', match })}>View</button>
                        <button className="button small" type="button" onClick={() => setSelection({ kind: 'edit', match })} disabled={disabled}>Edit</button>
                        {excluded.has(match.id) && <button className="button small restore-button" type="button" onClick={() => run({ type: 'restore', id: match.id })} disabled={disabled}>Restore to Leaderboard</button>}
                        <button className="button small danger-quiet" type="button" onClick={() => setSelection({ kind: 'delete', match })} disabled={disabled}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="history-empty muted">Submitted matches appear here.</p>}
      </section>
      {viewed && <MatchDetails match={viewed} excluded={excluded.has(viewed.id)} onClose={close} disabled={disabled || !state.history.some(match => match.id === viewed.id)} onEdit={() => setSelection({ kind: 'edit', match: viewed })} />}
      {selection?.kind === 'edit' && <EditMatch match={selection.match} disabled={disabled} dispatch={dispatch} onClose={close} />}
      {selection?.kind === 'delete' && (
        <Confirm
          title="Delete this match?"
          confirmLabel="Delete match"
          onClose={close}
          onConfirm={() => dispatch({ type: 'delete', id: selection.match.id, revision: selection.match.revision })}
        >
          This removes the result from match history and removes its leaderboard entries.
        </Confirm>
      )}
      {selection?.kind === 'deleteAll' && (
        <Confirm
          title="Delete all matches?"
          confirmLabel="Delete all matches"
          onClose={close}
          onConfirm={() => dispatch({ type: 'deleteAll', matchIds: selection.matchIds })}
        >
          This permanently removes {number.format(selection.matchIds.length)} saved {selection.matchIds.length === 1 ? 'match' : 'matches'} and the associated leaderboard entries.
        </Confirm>
      )}
      {selection?.kind === 'clear' && (
        <Confirm title="Clear the leaderboard?" confirmLabel="Clear leaderboard" onClose={close} onConfirm={() => dispatch({ type: 'clearLeaderboard' })}>
          All current results will be excluded from the leaderboard. You can restore matches individually from match history.
        </Confirm>
      )}
    </main>
  )
}
