import { TEAM_LABELS } from './domain.ts'
import type { CompletedMatch } from './domain.ts'

function csvText(value: string) {
  // A text cell starting with a formula operator must stay text in spreadsheet apps.
  const safe = /^(?:\s*[=+@\-＝＋＠－]|[\t\r\n])/.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}

export function matchHistoryCsv(matches: CompletedMatch[]) {
  const headings = [
    'Match ID', 'Finished at (UTC)', 'Submitted at (UTC)', 'Red Team name', 'Red Team score',
    'Blue Team name', 'Blue Team score', 'Winner', 'Combined score',
  ]
  const rows = matches.map(match => [
    csvText(match.id),
    csvText(new Date(match.finishedAt).toISOString()),
    csvText(new Date(match.submittedAt).toISOString()),
    csvText(match.names.red),
    match.scores.red,
    csvText(match.names.blue),
    match.scores.blue,
    csvText(match.result === 'tie' ? 'Tie' : TEAM_LABELS[match.result]),
    BigInt(match.scores.red) + BigInt(match.scores.blue),
  ].join(','))
  return `${[headings.join(','), ...rows].join('\r\n')}\r\n`
}

export function downloadMatchHistory(matches: CompletedMatch[]) {
  const date = new Date().toISOString().slice(0, 10)
  const file = new Blob(['\uFEFF', matchHistoryCsv(matches)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = `ftc-scores-${date}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
