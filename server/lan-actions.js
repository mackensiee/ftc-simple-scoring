import { SCORING_ACTIONS, TEAMS, TIMER_COMMANDS, validDisplayLayout, validLeaderboardView, validMatchDuration, validScore, validTheme } from '../src/domain.ts'

export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const identifier = value => typeof value === 'string' && value.length > 0
const text = value => typeof value === 'string'
const pair = (value, valid) => object(value) && TEAMS.every(team => valid(value[team]))

export function validAction(action) {
  if (!object(action)) return false
  switch (action.type) {
    case 'start':
    case 'pause':
    case 'resume':
    case 'expire':
    case 'submit':
    case 'next':
      return identifier(action.matchId)
    case 'reset':
      return identifier(action.matchId) && typeof action.confirmed === 'boolean'
    case 'teamTimer':
      return identifier(action.matchId) && TEAMS.includes(action.team) && TIMER_COMMANDS.includes(action.command)
    case 'score':
    case 'unscore':
      return identifier(action.matchId) && TEAMS.includes(action.team) && SCORING_ACTIONS.includes(action.kind)
    case 'publish':
    case 'setTeamName':
      return identifier(action.matchId) && TEAMS.includes(action.team) && text(action.name)
    case 'edit':
      return identifier(action.id) && validScore(action.revision) && pair(action.names, text) && pair(action.scores, validScore)
    case 'delete':
      return identifier(action.id) && validScore(action.revision)
    case 'deleteAll':
      return Array.isArray(action.matchIds) && action.matchIds.every(identifier)
    case 'clearLeaderboard':
      return true
    case 'restore':
      return identifier(action.id)
    case 'setLimit':
      return validScore(action.limit) && action.limit > 0
    case 'setLeaderboardView':
      return validLeaderboardView(action.view)
    case 'setDisplayLayout':
      return validDisplayLayout(action.layout)
    case 'setScoring':
      return object(action.points) && Object.entries(action.points).every(([kind, value]) =>
        SCORING_ACTIONS.includes(kind) && validScore(value))
    case 'setMatchDuration':
      return validMatchDuration(action.duration)
    case 'setTheme':
      return validTheme(action.theme)
    default:
      return false
  }
}
