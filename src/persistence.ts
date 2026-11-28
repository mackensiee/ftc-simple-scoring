import {
  DEFAULT_DISPLAY_LAYOUT, DEFAULT_LEADERBOARD_VIEW, DEFAULT_SCORING, DEFAULT_THEME, LEGACY_DEFAULT_SCORING, MATCH_DURATION,
  SCORING_ACTIONS, SCORING_VERSION, TEAMS,
  matchResult, validDisplayLayout, validLeaderboardView, validScore, validTheme,
} from './domain.ts'
import type { AppState, CompletedMatch, CurrentMatch, TeamPair, Timer } from './domain.ts'

export const STORAGE_KEY = 'ftc-score-tracker'
/** Longest match a saved record may describe. Records keep the length they were played at. */
const MAX_SAVED_DURATION = 60 * 60_000

export class StorageProblem extends Error {
  readonly recoverable: boolean

  constructor(message: string, recoverable = false) {
    super(message)
    this.recoverable = recoverable
  }
}

type Dictionary = Record<string, unknown>
const object = (value: unknown): value is Dictionary => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string'
const identifier = (value: unknown): value is string => text(value) && value.length > 0
const flag = (value: unknown): value is boolean => typeof value === 'boolean'
const timestamp = (value: unknown): value is number => validScore(value) && value <= 8.64e15

function pair<T>(value: unknown, valid: (entry: unknown) => entry is T): value is TeamPair<T> {
  return object(value) && TEAMS.every(team => valid(value[team]))
}

function validTimer(value: unknown): value is Timer {
  if (!object(value)) return false
  if (value.status === 'ready') return true
  if (value.status === 'finished') return timestamp(value.finishedAt)
  // Allow up to MAX_SAVED_DURATION so a match saved before the match length changed still loads.
  const validRemaining = validScore(value.remaining) && value.remaining > 0 && value.remaining <= Math.max(MATCH_DURATION, MAX_SAVED_DURATION)
  if (value.status === 'running') return validRemaining && timestamp(value.since)
  return value.status === 'paused' && validRemaining
}

function validCurrent(value: unknown): value is CurrentMatch {
  if (!object(value) || !identifier(value.id) || !pair(value.names, text) || !validScore(value.hiveTips) ||
    !pair(value.scores, validScore) || !validTimer(value.timer)) return false
  if (!flag(value.submitted) || (value.submitted && value.timer.status !== 'finished')) return false
  return value.timer.status === 'ready' ? value.startedAt === null : timestamp(value.startedAt)
}

function validRecord(value: unknown, revision: number): value is CompletedMatch {
  return object(value) && identifier(value.id) && pair(value.scores, validScore) &&
    pair(value.names, text) && pair(value.included, flag) && timestamp(value.finishedAt) &&
    timestamp(value.submittedAt) && validScore(value.duration) && value.duration > 0 && value.duration <= MAX_SAVED_DURATION &&
    value.result === matchResult(value.scores) &&
    validScore(value.revision) && value.revision > 0 && value.revision <= revision
}

function validState(value: unknown): value is AppState {
  if (!object(value) || value.schemaVersion !== 1 || !identifier(value.generation) || !validScore(value.revision) ||
    !identifier(value.updateId) || !timestamp(value.updatedAt) || !validCurrent(value.current) || !validTheme(value.theme) ||
    !validDisplayLayout(value.displayLayout) || value.scoringVersion !== SCORING_VERSION) return false
  const { revision, current, history, leaderboard, scoring } = value
  if (!object(scoring) || !SCORING_ACTIONS.every(kind => validScore(scoring[kind]))) return false
  if (!Array.isArray(history) || !history.every(record => validRecord(record, revision))) return false
  const ids = new Set(history.map(record => record.id))
  if (ids.size !== history.length || !object(leaderboard) || !validScore(leaderboard.limit) || leaderboard.limit < 1 ||
    !validLeaderboardView(leaderboard.view) ||
    !Array.isArray(leaderboard.excludedMatchIds) ||
    !leaderboard.excludedMatchIds.every(id => identifier(id) && ids.has(id))) return false
  const currentRecord = history.find(record => record.id === current.id)
  return !currentRecord || (current.submitted && TEAMS.every(team => currentRecord.scores[team] === current.scores[team]))
}

export function decodeState(raw: string): AppState {
  const corrupt = 'Saved data is damaged. Recover storage to preserve a copy and continue.'
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw new StorageProblem(corrupt, true)
  }
  if (object(value) && validScore(value.schemaVersion) && value.schemaVersion > 1) {
    throw new StorageProblem('This data was saved by a newer app version. Open that version to continue.')
  }
  if (object(value) && value.schemaVersion === 1 && !('scoring' in value)) {
    value = { ...value, scoring: { ...DEFAULT_SCORING } }
  }
  if (object(value) && value.schemaVersion === 1) {
    delete value.navyPanelColor
    if (!validTheme(value.theme)) value.theme = DEFAULT_THEME
    if (object(value.leaderboard) && !validLeaderboardView(value.leaderboard.view)) {
      value.leaderboard = { ...value.leaderboard, view: DEFAULT_LEADERBOARD_VIEW }
    }
    if (!validDisplayLayout(value.displayLayout)) value.displayLayout = DEFAULT_DISPLAY_LAYOUT
    if (object(value.current) && !('names' in value.current)) value.current = { ...value.current, names: { red: '', blue: '' } }
    if (object(value.current) && !('hiveTips' in value.current)) value.current = { ...value.current, hiveTips: 0 }
    if (value.scoringVersion !== SCORING_VERSION) {
      const scoring = value.scoring
      const onLegacyDefaults = object(scoring) && SCORING_ACTIONS.every(kind => scoring[kind] === LEGACY_DEFAULT_SCORING[kind])
      if (onLegacyDefaults) value.scoring = { ...DEFAULT_SCORING }
      value.scoringVersion = SCORING_VERSION
    }
  }
  if (!validState(value)) throw new StorageProblem(corrupt, true)
  return value
}

export function readRaw(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    throw new StorageProblem('Browser storage is unavailable. Enable it for this address and retry.')
  }
}

export function saveState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    throw new StorageProblem('The change could not be saved. Check that browser storage is available and has space, then retry.')
  }
}

export function backUp(raw: string, id: string): void {
  try {
    localStorage.setItem(`${STORAGE_KEY}:recovery:${id}`, raw)
  } catch {
    throw new StorageProblem('A recovery copy could not be saved. Free some browser storage and retry.')
  }
}
