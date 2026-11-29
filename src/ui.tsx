import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { matchResult, remainingTime, TEAM_LABELS } from './domain.ts'
import type { CurrentMatch, Result, Team, Timer } from './domain.ts'

export const number = new Intl.NumberFormat()
export const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function resultText(result: Result) {
  return result === 'tie' ? 'Tie' : TEAM_LABELS[result]
}

export function timeText(seconds: number, padMinutes = true) {
  const minutes = Math.floor(seconds / 60).toString().padStart(padMinutes ? 2 : 1, '0')
  return `${minutes}:${(seconds % 60).toString().padStart(2, '0')}`
}

export function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="page-heading"><h1>{title}</h1>{children}</div>
}

export function TeamTag({ team, children }: { team: Result; children?: ReactNode }) {
  return <span className={`team-tag ${team}`}>{children ?? resultText(team)}</span>
}

const TIMER_LABELS = {
  ready: 'Not started',
  running: 'In progress',
  paused: 'Paused',
  finished: 'Finished',
}

function useClock(timer: Timer, duration: number) {
  const [, update] = useState(0)
  useEffect(() => {
    if (timer.status !== 'running') return
    let timeout: number
    function tick() {
      const remaining = remainingTime(timer, Date.now())
      if (remaining > 0) {
        const untilNextSecond = remaining % 1000 || 1000
        timeout = window.setTimeout(() => {
          update(sequence => sequence + 1)
          tick()
        }, untilNextSecond)
      }
    }
    function refresh() {
      window.clearTimeout(timeout)
      update(sequence => sequence + 1)
      tick()
    }
    tick()
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timeout)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [timer])
  return remainingTime(timer, Date.now(), duration)
}

export function TeamClock({ team, timer, duration }: { team: Team; timer: Timer; duration: number }) {
  const remaining = useClock(timer, duration)
  const seconds = Math.ceil(remaining / 1000)
  return <div className="clock-value" data-wide={seconds >= 600 || undefined} role="timer" aria-label={`${TEAM_LABELS[team]} timer`}>{timeText(seconds, false)}</div>
}

export function MatchClock({ match, duration, spectator = false }: { match: CurrentMatch; duration: number; spectator?: boolean }) {
  const { timer, scores, submitted } = match
  const remaining = useClock(timer, duration)
  const status = timer.status === 'running' && remaining === 0 ? 'finished' : timer.status
  const result = matchResult(scores)
  const outcome = result === 'tie' ? 'Tied!' : `${TEAM_LABELS[result]} ${status === 'finished' ? 'wins!' : 'leads!'}`
  return (
    <div className={`match-clock ${status}`}>
      {!spectator && <span className={`clock-status ${status}`}><i aria-hidden="true" />{submitted ? 'Submitted' : TIMER_LABELS[status]}</span>}
      <div className="clock-value" role="timer" aria-label="Match timer">{timeText(Math.ceil(remaining / 1000), !spectator)}</div>
      {!spectator && <TeamTag team={result}>{outcome}</TeamTag>}
    </div>
  )
}

export function Modal({ title, onClose, children }: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])
  return (
    <dialog
      className="modal"
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="modal-heading">
        <h2 id="dialog-title">{title}</h2>
        <button className="button close-button" type="button" onClick={onClose} aria-label="Close dialog" />
      </div>
      {children}
    </dialog>
  )
}

export function Confirm({
  title, children, confirmLabel, onConfirm, onClose,
}: {
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  async function confirm() {
    setWorking(true)
    setError('')
    try {
      await onConfirm()
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The change could not be saved.')
      setWorking(false)
    }
  }

  return (
    <Modal title={title} onClose={working ? () => {} : onClose}>
      <p className="muted">{children}</p>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button className="button" type="button" onClick={onClose} disabled={working}>Cancel</button>
        <button className="button danger" type="button" onClick={() => void confirm()} disabled={working}>{confirmLabel}</button>
      </div>
    </Modal>
  )
}
