export const MATCH_DURATION = 120_000
export const DEFAULT_LEADERBOARD_LIMIT = 10
export const TEAMS = ['red', 'blue'] as const
export const TEAM_LABELS = { red: 'Red', blue: 'Blue' }
export const SCORING_ACTIONS = ['ball', 'hive'] as const
export const SCORING_LABELS = { ball: 'Score a ball', hive: 'Tip the hive' }
export const DEFAULT_SCORING = { ball: 1, hive: 20 }
export const THEMES = ['dark', 'dark-offbrand', 'navy', 'light', 'light-offbrand'] as const
export const DEFAULT_THEME = 'dark'

export type Team = typeof TEAMS[number]
export type TeamPair<T> = Record<Team, T>
export type ScoringAction = typeof SCORING_ACTIONS[number]
export type ScoringPoints = Record<ScoringAction, number>
export type Theme = typeof THEMES[number]
export type Result = Team | 'tie'
export type Timer =
  | { status: 'ready' }
  | { status: 'running'; remaining: number; since: number }
  | { status: 'paused'; remaining: number }
  | { status: 'finished'; finishedAt: number }

export type CurrentMatch = {
  id: string
  scores: TeamPair<number>
  startedAt: number | null
  submitted: boolean
  timer: Timer
}

export type CompletedMatch = {
  id: string
  scores: TeamPair<number>
  names: TeamPair<string>
  included: TeamPair<boolean>
  finishedAt: number
  submittedAt: number
  duration: number
  result: Result
  revision: number
}

export type AppState = {
  schemaVersion: 1
  generation: string
  revision: number
  updateId: string
  updatedAt: number
  current: CurrentMatch
  history: CompletedMatch[]
  leaderboard: { limit: number; excludedMatchIds: string[] }
  scoring: ScoringPoints
  theme: Theme
}

export type Action =
  | { type: 'start' | 'pause' | 'resume' | 'expire' | 'submit' | 'next'; matchId: string }
  | { type: 'reset'; matchId: string; confirmed: boolean }
  | { type: 'score' | 'unscore'; matchId: string; team: Team; kind: ScoringAction }
  | { type: 'publish'; matchId: string; team: Team; name: string }
  | { type: 'edit'; id: string; revision: number; names: TeamPair<string>; scores: TeamPair<number> }
  | { type: 'delete'; id: string; revision: number }
  | { type: 'deleteAll'; matchIds: string[] }
  | { type: 'clearLeaderboard' }
  | { type: 'restore'; id: string }
  | { type: 'setLimit'; limit: number }
  | { type: 'setScoring'; points: Partial<ScoringPoints> }
  | { type: 'setTheme'; theme: Theme }

export class ActionError extends Error {}

const newMatch = (id: string): CurrentMatch => ({
  id,
  scores: { red: 0, blue: 0 },
  startedAt: null,
  submitted: false,
  timer: { status: 'ready' },
})

export function createState(id: string, now: number): AppState {
  return {
    schemaVersion: 1,
    generation: id,
    revision: 0,
    updateId: id,
    updatedAt: now,
    current: newMatch(id),
    history: [],
    leaderboard: { limit: DEFAULT_LEADERBOARD_LIMIT, excludedMatchIds: [] },
    scoring: { ...DEFAULT_SCORING },
    theme: DEFAULT_THEME,
  }
}

export function remainingTime(timer: Timer, now: number): number {
  switch (timer.status) {
    case 'ready': return MATCH_DURATION
    case 'running': return Math.max(0, timer.remaining - Math.max(0, now - timer.since))
    case 'paused': return timer.remaining
    case 'finished': return 0
  }
}

export function matchResult(scores: TeamPair<number>): Result {
  if (scores.red === scores.blue) return 'tie'
  return scores.red > scores.blue ? 'red' : 'blue'
}

export function validScore(score: unknown): score is number {
  return typeof score === 'number' && Number.isSafeInteger(score) && score >= 0
}

export function validTheme(theme: unknown): theme is Theme {
  return THEMES.some(option => option === theme)
}

export function finishExpired(state: AppState, now: number): AppState {
  const { current } = state
  const { timer } = current
  if (timer.status !== 'running' || remainingTime(timer, now) > 0) return state
  return {
    ...state,
    current: { ...current, timer: { status: 'finished', finishedAt: timer.since + timer.remaining } },
  }
}

function replaceRecord(state: AppState, record: CompletedMatch): AppState {
  return {
    ...state,
    history: state.history.map(match => match.id === record.id ? { ...record, revision: state.revision + 1 } : match),
  }
}

export function applyAction(state: AppState, action: Action, now: number, updateId: string): AppState {
  const current = state.current
  const timer = current.timer
  if ('matchId' in action && action.matchId !== current.id) {
    if (action.type === 'expire') return state
    throw new ActionError('The current match changed in another tab. Try again on the new match.')
  }

  switch (action.type) {
    case 'expire':
      return finishExpired(state, now)
    case 'start':
      if (timer.status !== 'ready') return state
      return { ...state, current: { ...current, startedAt: now, timer: { status: 'running', since: now, remaining: MATCH_DURATION } } }
    case 'pause':
      if (timer.status !== 'running') return state
      return { ...state, current: { ...current, timer: { status: 'paused', remaining: remainingTime(timer, now) } } }
    case 'resume':
      if (timer.status !== 'paused') return state
      return { ...state, current: { ...current, timer: { ...timer, status: 'running', since: now } } }
    case 'reset':
      if (!action.confirmed && (current.scores.red || current.scores.blue)) {
        throw new ActionError('Points were added in another tab. Confirm the reset to clear them.')
      }
      return { ...state, current: newMatch(updateId) }
    case 'next':
      if (!current.submitted) return state
      return { ...state, current: newMatch(updateId) }
    case 'score':
    case 'unscore': {
      const points = state.scoring[action.kind]
      if (points === 0) return state
      const score = current.scores[action.team] + (action.type === 'score' ? points : -points)
      if (score < 0) throw new ActionError(`${TEAM_LABELS[action.team]} does not have enough points for this correction.`)
      if (!validScore(score)) throw new ActionError('This team already has the maximum supported score.')
      const scores = { ...current.scores, [action.team]: score }
      const record = current.submitted ? state.history.find(match => match.id === current.id) : undefined
      const next = { ...state, current: { ...current, scores } }
      return record ? replaceRecord(next, { ...record, scores, result: matchResult(scores) }) : next
    }
    case 'submit': {
      if (timer.status !== 'finished' || current.submitted || state.history.some(match => match.id === current.id)) return state
      const record: CompletedMatch = {
        id: current.id,
        scores: current.scores,
        names: { red: '', blue: '' },
        included: { red: false, blue: false },
        finishedAt: timer.finishedAt,
        submittedAt: now,
        duration: MATCH_DURATION,
        result: matchResult(current.scores),
        revision: state.revision + 1,
      }
      return { ...state, current: { ...current, submitted: true }, history: [record, ...state.history] }
    }
    case 'publish': {
      const record = state.history.find(match => match.id === action.matchId)
      if (!record) throw new ActionError('This match is no longer available in history.')
      if (state.leaderboard.excludedMatchIds.includes(record.id)) {
        throw new ActionError('Restore this match in Admin before adding a leaderboard entry.')
      }
      if (record.included[action.team]) return state
      const name = action.name.trim()
      if (!name) throw new ActionError('Enter a team name to add its score.')
      return replaceRecord(state, {
        ...record,
        names: { ...record.names, [action.team]: name },
        included: { ...record.included, [action.team]: true },
      })
    }
    case 'edit':
    case 'delete': {
      const record = state.history.find(match => match.id === action.id)
      if (!record || record.revision !== action.revision) {
        throw new ActionError('This result changed in another tab. Close this window and reopen the result to try again.')
      }
      if (action.type === 'delete') {
        return {
          ...state,
          history: state.history.filter(match => match.id !== action.id),
          leaderboard: {
            ...state.leaderboard,
            excludedMatchIds: state.leaderboard.excludedMatchIds.filter(id => id !== action.id),
          },
        }
      }
      const { scores } = action
      if (!validScore(scores.red) || !validScore(scores.blue)) throw new ActionError('Use nonnegative whole numbers for scores.')
      const names = { red: action.names.red.trim(), blue: action.names.blue.trim() }
      const next = current.id === record.id ? { ...state, current: { ...current, scores } } : state
      return replaceRecord(next, { ...record, scores, names, result: matchResult(scores) })
    }
    case 'deleteAll':
      if (!state.history.length) return state
      if (state.history.length !== action.matchIds.length || state.history.some((match, index) => match.id !== action.matchIds[index])) {
        throw new ActionError('The match list changed in another tab. Close this window and confirm again.')
      }
      return { ...state, history: [], leaderboard: { ...state.leaderboard, excludedMatchIds: [] } }
    case 'clearLeaderboard':
      return { ...state, leaderboard: { ...state.leaderboard, excludedMatchIds: state.history.map(match => match.id) } }
    case 'restore':
      if (!state.leaderboard.excludedMatchIds.includes(action.id)) return state
      return {
        ...state,
        leaderboard: {
          ...state.leaderboard,
          excludedMatchIds: state.leaderboard.excludedMatchIds.filter(id => id !== action.id),
        },
      }
    case 'setLimit':
      if (!Number.isSafeInteger(action.limit) || action.limit < 1) throw new ActionError('Enter a positive whole number of entries.')
      return { ...state, leaderboard: { ...state.leaderboard, limit: action.limit } }
    case 'setScoring': {
      const scoring = { ...state.scoring, ...action.points }
      if (!SCORING_ACTIONS.every(kind => validScore(scoring[kind]))) {
        throw new ActionError('Enter nonnegative whole numbers for point values.')
      }
      if (SCORING_ACTIONS.every(kind => scoring[kind] === state.scoring[kind])) return state
      return { ...state, scoring }
    }
    case 'setTheme':
      if (!validTheme(action.theme)) throw new ActionError('Choose an available appearance theme.')
      return state.theme === action.theme ? state : { ...state, theme: action.theme }
  }
}

export function leaderboardEntries(state: AppState) {
  const excluded = new Set(state.leaderboard.excludedMatchIds)
  return state.history
    .filter(match => !excluded.has(match.id))
    .flatMap(match => TEAMS.filter(team => match.included[team] && match.names[team].trim()).map(team => ({
      matchId: match.id,
      team,
      name: match.names[team],
      score: match.scores[team],
      finishedAt: match.finishedAt,
      submittedAt: match.submittedAt,
    })))
    .sort((a, b) => b.score - a.score || b.finishedAt - a.finishedAt || b.submittedAt - a.submittedAt || a.matchId.localeCompare(b.matchId))
    .slice(0, state.leaderboard.limit)
}
