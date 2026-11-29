export const MATCH_DURATION = 60_000
export const MAX_MATCH_DURATION = 60 * 60_000
export const DEFAULT_LEADERBOARD_LIMIT = 10
export const TEAMS = ['red', 'blue'] as const
export const TEAM_LABELS = { red: 'Red', blue: 'Blue' }
export const SCORING_ACTIONS = ['ball', 'hive'] as const
export const SCORING_LABELS = { ball: 'Score a ball', hive: 'Tip the hive' }
export const DEFAULT_SCORING = { ball: 10, hive: 50 }
/** Saves still on these original defaults move to DEFAULT_SCORING once, when first loaded. */
export const LEGACY_DEFAULT_SCORING = { ball: 1, hive: 20 }
export const SCORING_VERSION = 2
export const THEMES = ['dark', 'dark-offbrand', 'navy', 'light', 'light-offbrand'] as const
export const DEFAULT_THEME = 'dark'
export const LEADERBOARD_VIEWS = ['today', 'rotate'] as const
export const LEADERBOARD_VIEW_LABELS = { today: 'Best of today', rotate: 'Top 5 today ↔ Last 30 min' }
export const DEFAULT_LEADERBOARD_VIEW = 'today'
export const RECENT_WINDOW = 30 * 60_000
export const ROTATE_TODAY_TOP = 5
export const DISPLAY_LAYOUTS = ['split', 'match', 'leaderboard'] as const
export const DISPLAY_LAYOUT_LABELS = { split: 'Match + leaderboard', match: 'Match only', leaderboard: 'Leaderboard only' }
export const DEFAULT_DISPLAY_LAYOUT = 'split'
export const TIMER_COMMANDS = ['start', 'pause', 'resume', 'reset'] as const

export type Team = typeof TEAMS[number]
export type TeamPair<T> = Record<Team, T>
export type ScoringAction = typeof SCORING_ACTIONS[number]
export type ScoringPoints = Record<ScoringAction, number>
export type Theme = typeof THEMES[number]
export type LeaderboardView = typeof LEADERBOARD_VIEWS[number]
export type LeaderboardPeriod = 'today' | 'recent'
export type DisplayLayout = typeof DISPLAY_LAYOUTS[number]
export type Result = Team | 'tie'
export type TimerCommand = typeof TIMER_COMMANDS[number]
export type Timer =
  | { status: 'ready' }
  | { status: 'running'; remaining: number; since: number }
  | { status: 'paused'; remaining: number }
  | { status: 'finished'; finishedAt: number }

export type CurrentMatch = {
  id: string
  /** Team name or member usernames for each alliance, entered on the Scoring page before or during the match. */
  names: TeamPair<string>
  /** Number of "Tip the hive" presses this match; each increase plays the hive sound. */
  hiveTips: number
  scores: TeamPair<number>
  startedAt: number | null
  /** Configured duration captured at Start Match. Older saves used the fixed default. */
  duration?: number
  submitted: boolean
  timer: Timer
  teamTimers: TeamPair<Timer>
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
  leaderboard: { limit: number; excludedMatchIds: string[]; view: LeaderboardView }
  scoring: ScoringPoints
  matchDuration: number
  theme: Theme
  displayLayout: DisplayLayout
  /** Set to SCORING_VERSION once saved points have been moved off the original 1 / 20 defaults. */
  scoringVersion: number
}

export type Action =
  | { type: 'start' | 'pause' | 'resume' | 'expire' | 'submit' | 'next'; matchId: string }
  | { type: 'reset'; matchId: string; confirmed: boolean }
  | { type: 'teamTimer'; matchId: string; team: Team; command: TimerCommand }
  | { type: 'score' | 'unscore'; matchId: string; team: Team; kind: ScoringAction }
  | { type: 'publish'; matchId: string; team: Team; name: string }
  | { type: 'setTeamName'; matchId: string; team: Team; name: string }
  | { type: 'edit'; id: string; revision: number; names: TeamPair<string>; scores: TeamPair<number> }
  | { type: 'delete'; id: string; revision: number }
  | { type: 'deleteAll'; matchIds: string[] }
  | { type: 'clearLeaderboard' }
  | { type: 'restore'; id: string }
  | { type: 'setLimit'; limit: number }
  | { type: 'setLeaderboardView'; view: LeaderboardView }
  | { type: 'setDisplayLayout'; layout: DisplayLayout }
  | { type: 'setScoring'; points: Partial<ScoringPoints> }
  | { type: 'setMatchDuration'; duration: number }
  | { type: 'setTheme'; theme: Theme }

export class ActionError extends Error {}

export const MAX_TEAM_NAME_LENGTH = 80

export function createTeamTimers(): TeamPair<Timer> {
  return { red: { status: 'ready' }, blue: { status: 'ready' } }
}

const newMatch = (id: string): CurrentMatch => ({
  id,
  names: { red: '', blue: '' },
  hiveTips: 0,
  scores: { red: 0, blue: 0 },
  startedAt: null,
  submitted: false,
  timer: { status: 'ready' },
  teamTimers: createTeamTimers(),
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
    leaderboard: { limit: DEFAULT_LEADERBOARD_LIMIT, excludedMatchIds: [], view: DEFAULT_LEADERBOARD_VIEW },
    scoring: { ...DEFAULT_SCORING },
    matchDuration: MATCH_DURATION,
    theme: DEFAULT_THEME,
    displayLayout: DEFAULT_DISPLAY_LAYOUT,
    scoringVersion: SCORING_VERSION,
  }
}

export function remainingTime(timer: Timer, now: number, duration = MATCH_DURATION): number {
  switch (timer.status) {
    case 'ready': return duration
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

export function validMatchDuration(duration: unknown): duration is number {
  return validScore(duration) && duration >= 1000 && duration <= MAX_MATCH_DURATION && duration % 1000 === 0
}

export function validLeaderboardView(view: unknown): view is LeaderboardView {
  return LEADERBOARD_VIEWS.some(option => option === view)
}

export function validDisplayLayout(layout: unknown): layout is DisplayLayout {
  return DISPLAY_LAYOUTS.some(option => option === layout)
}

export function validTheme(theme: unknown): theme is Theme {
  return THEMES.some(option => option === theme)
}

function controlTimer(timer: Timer, command: TimerCommand, now: number, duration: number): Timer {
  switch (command) {
    case 'start':
      return timer.status === 'ready' ? { status: 'running', since: now, remaining: duration } : timer
    case 'pause':
      return timer.status === 'running' ? { status: 'paused', remaining: remainingTime(timer, now) } : timer
    case 'resume':
      return timer.status === 'paused' ? { ...timer, status: 'running', since: now } : timer
    case 'reset':
      return timer.status === 'ready' ? timer : { status: 'ready' }
  }
}

function finishTimer(timer: Timer, now: number): Timer {
  if (timer.status !== 'running' || remainingTime(timer, now) > 0) return timer
  return { status: 'finished', finishedAt: timer.since + timer.remaining }
}

export function finishExpired(state: AppState, now: number): AppState {
  const { current } = state
  const timer = finishTimer(current.timer, now)
  const red = finishTimer(current.teamTimers.red, now)
  const blue = finishTimer(current.teamTimers.blue, now)
  if (timer === current.timer && red === current.teamTimers.red && blue === current.teamTimers.blue) return state
  return { ...state, current: { ...current, timer, teamTimers: { red, blue } } }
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
    case 'pause':
    case 'resume': {
      const next = controlTimer(timer, action.type, now, state.matchDuration)
      if (next === timer) return state
      const started = action.type === 'start' ? { startedAt: now, duration: state.matchDuration } : {}
      return { ...state, current: { ...current, ...started, timer: next } }
    }
    case 'teamTimer': {
      const { team, command } = action
      const next = controlTimer(current.teamTimers[team], command, now, state.matchDuration)
      if (next === current.teamTimers[team]) return state
      return { ...state, current: { ...current, teamTimers: { ...current.teamTimers, [team]: next } } }
    }
    case 'reset':
      if (!action.confirmed && (current.scores.red || current.scores.blue)) {
        throw new ActionError('Points were added in another tab. Confirm the reset to clear them.')
      }
      return { ...state, current: newMatch(updateId) }
    case 'next':
      // After the clock runs out the operator may move on without submitting; that match is not saved.
      if (!current.submitted && timer.status !== 'finished') return state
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
      const hiveTips = current.hiveTips + (action.type === 'score' && action.kind === 'hive' ? 1 : 0)
      const next = { ...state, current: { ...current, scores, hiveTips } }
      return record ? replaceRecord(next, { ...record, scores, result: matchResult(scores) }) : next
    }
    case 'submit': {
      if (timer.status !== 'finished' || current.submitted || state.history.some(match => match.id === current.id)) return state
      // Teams named before submitting go straight onto the leaderboard under that name.
      const names = { red: current.names.red.trim(), blue: current.names.blue.trim() }
      const record: CompletedMatch = {
        id: current.id,
        scores: current.scores,
        names,
        included: { red: Boolean(names.red), blue: Boolean(names.blue) },
        finishedAt: timer.finishedAt,
        submittedAt: now,
        duration: current.duration ?? MATCH_DURATION,
        result: matchResult(current.scores),
        revision: state.revision + 1,
      }
      return { ...state, current: { ...current, submitted: true }, history: [record, ...state.history] }
    }
    case 'setTeamName': {
      const name = action.name.slice(0, MAX_TEAM_NAME_LENGTH)
      if (current.names[action.team] === name) return state
      const next = { ...state, current: { ...current, names: { ...current.names, [action.team]: name } } }
      const record = current.submitted ? state.history.find(match => match.id === current.id) : undefined
      if (!record || state.leaderboard.excludedMatchIds.includes(record.id)) return next
      // Renaming after submission updates the saved result and its leaderboard entry.
      const trimmed = name.trim()
      return replaceRecord(next, {
        ...record,
        names: { ...record.names, [action.team]: trimmed },
        included: { ...record.included, [action.team]: record.included[action.team] || Boolean(trimmed) },
      })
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
    case 'setLeaderboardView':
      if (!validLeaderboardView(action.view)) throw new ActionError('Choose an available leaderboard view.')
      if (state.leaderboard.view === action.view) return state
      return { ...state, leaderboard: { ...state.leaderboard, view: action.view } }
    case 'setDisplayLayout':
      if (!validDisplayLayout(action.layout)) throw new ActionError('Choose an available display layout.')
      return state.displayLayout === action.layout ? state : { ...state, displayLayout: action.layout }
    case 'setScoring': {
      const scoring = { ...state.scoring, ...action.points }
      if (!SCORING_ACTIONS.every(kind => validScore(scoring[kind]))) {
        throw new ActionError('Enter nonnegative whole numbers for point values.')
      }
      if (SCORING_ACTIONS.every(kind => scoring[kind] === state.scoring[kind])) return state
      return { ...state, scoring }
    }
    case 'setMatchDuration':
      if (!validMatchDuration(action.duration)) throw new ActionError(`Enter a whole number of seconds from 1 to ${MAX_MATCH_DURATION / 1000}.`)
      return state.matchDuration === action.duration ? state : { ...state, matchDuration: action.duration }
    case 'setTheme':
      if (!validTheme(action.theme)) throw new ActionError('Choose an available appearance theme.')
      return state.theme === action.theme ? state : { ...state, theme: action.theme }
  }
}

/** Start of a leaderboard period: local midnight, or the current 30-minute block (:00 or :30). */
export function periodStart(period: LeaderboardPeriod, now: number): number {
  if (period === 'recent') return Math.floor(now / RECENT_WINDOW) * RECENT_WINDOW
  return new Date(now).setHours(0, 0, 0, 0)
}

/** Ranked leaderboard rows. With a filter, only scores finished since `since`; otherwise every eligible score. */
export function leaderboardEntries(state: AppState, filter?: { since: number; limit: number }) {
  const excluded = new Set(state.leaderboard.excludedMatchIds)
  const since = filter?.since ?? -Infinity
  return state.history
    .filter(match => !excluded.has(match.id) && match.finishedAt >= since)
    .flatMap(match => TEAMS.filter(team => match.included[team] && match.names[team].trim()).map(team => ({
      matchId: match.id,
      team,
      name: match.names[team],
      score: match.scores[team],
      finishedAt: match.finishedAt,
      submittedAt: match.submittedAt,
    })))
    .sort((a, b) => b.score - a.score || b.finishedAt - a.finishedAt || b.submittedAt - a.submittedAt || a.matchId.localeCompare(b.matchId))
    .slice(0, filter?.limit ?? state.leaderboard.limit)
}
