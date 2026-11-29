import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { leaderboardEntries, periodStart, RECENT_WINDOW, ROTATE_TODAY_TOP } from './domain.ts'
import type { AppState, LeaderboardPeriod } from './domain.ts'
import { number } from './ui.tsx'

const TODAY_PHASE_MS = 10_000
const RECENT_PINNED = 3
const SCROLL_PX_PER_SECOND = 40
const SCROLL_HOLD_MS = 2500
const PAGE_HOLD_MS = 4000

const resetTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

type Entry = ReturnType<typeof leaderboardEntries>[number]

function Row({ entry, rank, index }: { entry: Entry; rank: number; index: number }) {
  return (
    <li style={{ '--row': index } as CSSProperties}>
      <span className="leaderboard-rank">{rank}</span>
      <span className={`leaderboard-name ${entry.team}`}>{entry.name}</span>
      <strong>{number.format(entry.score)}</strong>
    </li>
  )
}

/**
 * Fills the space under the pinned rows, holds, scrolls slowly to the
 * bottom, holds again, and reports `onDone`. If everything fits, it holds for TODAY_PHASE_MS instead.
 */
function ScrollingRows({ entries, firstRank, onDone }: { entries: Entry[]; firstRank: number; onDone: () => void }) {
  const viewport = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => {
    const element = viewport.current
    let frame = 0
    let timer = window.setTimeout(start, SCROLL_HOLD_MS)
    const finish = () => { timer = window.setTimeout(() => done.current(), SCROLL_HOLD_MS) }

    // Reduced motion: jump a screenful at a time instead of gliding, so every team is still shown.
    function page(element: HTMLDivElement, distance: number) {
      if (element.scrollTop >= distance) return finish()
      element.scrollTop = Math.min(distance, element.scrollTop + element.clientHeight)
      timer = window.setTimeout(() => page(element, distance), PAGE_HOLD_MS)
    }

    function start() {
      const distance = element ? element.scrollHeight - element.clientHeight : 0
      if (!element || element.clientHeight === 0 || distance <= 0) {
        timer = window.setTimeout(() => done.current(), TODAY_PHASE_MS - SCROLL_HOLD_MS)
        return
      }
      if (prefersReducedMotion()) return page(element, distance)
      const began = performance.now()
      const step = (time: number) => {
        const travelled = ((time - began) / 1000) * SCROLL_PX_PER_SECOND
        element.scrollTop = Math.min(travelled, distance)
        if (travelled < distance) frame = requestAnimationFrame(step)
        else finish()
      }
      frame = requestAnimationFrame(step)
    }

    return () => {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div className="leaderboard-scroll" ref={viewport}>
      <ol className="leaderboard-list" role="list" start={firstRank}>
        {entries.map((entry, index) => <Row key={`${entry.matchId}-${entry.team}`} entry={entry} rank={firstRank + index} index={index} />)}
      </ol>
    </div>
  )
}

function Heading({ title, caption }: { title: string; caption: string }) {
  return (
    <div className="section-heading">
      <h2 id="leaderboard-heading">{title}</h2>
      <span className="muted">{caption}</span>
    </div>
  )
}

function Empty({ children }: { children: string }) {
  return <p className="leaderboard-empty muted">{children}</p>
}

function TodayBoard({ entries, limit, rotating }: { entries: Entry[]; limit: number; rotating: boolean }) {
  return (
    <>
      <Heading title={rotating ? `Top ${ROTATE_TODAY_TOP} today` : 'Best of today'} caption={rotating ? 'Best of today' : `Top ${number.format(limit)}`} />
      {entries.length ? (
        <ol className="leaderboard-list" role="list">
          {entries.map((entry, index) => <Row key={`${entry.matchId}-${entry.team}`} entry={entry} rank={index + 1} index={index} />)}
        </ol>
      ) : <Empty>Scores appear here when they’re added after a match.</Empty>}
    </>
  )
}

function RecentBoard({ state, now, onDone }: { state: AppState; now: number; onDone: () => void }) {
  const since = periodStart('recent', now)
  const entries = leaderboardEntries(state, { since, limit: Number.POSITIVE_INFINITY })
  const pinned = entries.slice(0, RECENT_PINNED)
  const rest = entries.slice(RECENT_PINNED)

  useEffect(() => {
    if (rest.length) return
    const id = window.setTimeout(onDone, TODAY_PHASE_MS)
    return () => window.clearTimeout(id)
  }, [rest.length, onDone])

  return (
    <>
      <Heading title="Last 30 minutes" caption={`Resets ${resetTime.format(since + RECENT_WINDOW)}`} />
      {entries.length ? (
        <div className="leaderboard-recent-rows">
          <ol className="leaderboard-list leaderboard-pinned" role="list">
            {pinned.map((entry, index) => <Row key={`${entry.matchId}-${entry.team}`} entry={entry} rank={index + 1} index={index} />)}
          </ol>
          {rest.length > 0 && <ScrollingRows entries={rest} firstRank={RECENT_PINNED + 1} onDone={onDone} />}
        </div>
      ) : <Empty>No scores added in the last 30 minutes yet.</Empty>}
    </>
  )
}

/**
 * The Display's leaderboard. "Best of today" shows today's ranking. "Rotate" shows today's top 5 for 10 seconds,
 * then the last 30 minutes with the top 3 pinned while the rest scroll to the bottom, then starts over.
 */
export function LeaderboardBoard({ state, now }: { state: AppState; now: number }) {
  const rotating = state.leaderboard.view === 'rotate'
  const [phase, setPhase] = useState<{ period: LeaderboardPeriod; cycle: number }>({ period: 'today', cycle: 0 })
  const period = rotating ? phase.period : 'today'
  const todayLimit = rotating ? Math.min(ROTATE_TODAY_TOP, state.leaderboard.limit) : state.leaderboard.limit
  const todayEntries = leaderboardEntries(state, { since: periodStart('today', now), limit: todayLimit })
  const dailyBest = todayEntries[0]

  useEffect(() => {
    if (!rotating || phase.period !== 'today') return
    const id = window.setTimeout(() => setPhase(current => ({ period: 'recent', cycle: current.cycle + 1 })), TODAY_PHASE_MS)
    return () => window.clearTimeout(id)
  }, [rotating, phase])

  const [backToToday] = useState(() => () => setPhase(current => ({ period: 'today', cycle: current.cycle + 1 })))

  return (
    <div className="leaderboard-stack">
      <section className="panel daily-best" aria-labelledby="daily-best-heading">
        <h2 id="daily-best-heading">Highest score today</h2>
        <p className="daily-best-name">{dailyBest?.name ?? 'No scores posted yet'}</p>
        {dailyBest && <strong className="daily-best-score">{number.format(dailyBest.score)}</strong>}
      </section>
      <section className="panel leaderboard" aria-labelledby="leaderboard-heading">
        {/* Keyed by phase so each switch replays the entrance animation and restarts the scroll from the top. */}
        <div className="leaderboard-panel" key={`${period}-${rotating ? phase.cycle : 0}`}>
          {period === 'recent'
            ? <RecentBoard state={state} now={now} onDone={backToToday} />
            : <TodayBoard entries={todayEntries} limit={todayLimit} rotating={rotating} />}
        </div>
      </section>
    </div>
  )
}
