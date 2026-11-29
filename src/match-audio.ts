import { TEAMS } from './domain.ts'
import type { AppState } from './domain.ts'

type MatchCue = 'start' | 'finish'
type Cue = MatchCue | 'enabled' | 'hive'

const audioFiles = {
  start: new URL('./assets/ftc_match_start.mp3', import.meta.url),
  finish: new URL('./assets/ftc_match_end.mp3', import.meta.url),
}

export function matchCue(before: AppState, after: AppState): MatchCue | 'hive' | null {
  if (before.generation !== after.generation) return null
  const previous = before.current
  const current = after.current
  const sameMatch = previous.id === current.id
  if (current.timer.status === 'finished' && (!sameMatch || previous.timer.status !== 'finished')) return 'finish'
  if (sameMatch && TEAMS.some(team => {
    const previousTimer = previous.teamTimers[team]
    const timer = current.teamTimers[team]
    return timer.status === 'finished' && (previousTimer.status !== 'finished' || previousTimer.finishedAt !== timer.finishedAt)
  })) return 'finish'
  if (current.startedAt !== null && (!sameMatch || previous.startedAt === null)) return 'start'
  if (sameMatch && current.hiveTips > previous.hiveTips) return 'hive'
  return null
}

/** A short two-note chime, synthesized so no extra audio file is needed. */
const TONES: Record<'enabled' | 'hive', { type: OscillatorType; notes: number[]; length: number; volume: number }> = {
  enabled: { type: 'triangle', notes: [660], length: .09, volume: .16 },
  hive: { type: 'square', notes: [523, 784], length: .14, volume: 3 },
}

/**
 * Prepares match sounds inside the operator's click. `exclusive` (Scoring) lets only one tab play at a time
 * using a Web Lock. The Display opts out: it runs on another device over plain HTTP, where Web Locks are unavailable.
 */
export function openMatchAudio({ exclusive = true }: { exclusive?: boolean } = {}) {
  const locks = navigator.locks
  if ((exclusive && !locks) || typeof window.AudioContext !== 'function') {
    throw new Error('This browser cannot enable match sounds.')
  }

  // Create and resume the context directly inside the operator's click.
  const context = new window.AudioContext()
  const running = context.resume().then(() => context.state === 'running', () => false)
  const downloads = new AbortController()
  let release: () => void
  const stopped = new Promise<void>(resolve => { release = resolve })
  let closed = false
  let buffers: Record<MatchCue, AudioBuffer> | null = null

  function close() {
    if (closed) return
    closed = true
    downloads.abort()
    release()
    void context.close().catch(() => {})
  }

  async function load(cue: MatchCue) {
    try {
      const response = await fetch(audioFiles[cue], { signal: downloads.signal })
      if (!response.ok) throw new Error('Audio file unavailable')
      return await context.decodeAudioData(await response.arrayBuffer())
    } catch {
      throw new Error(`The match ${cue === 'start' ? 'start' : 'end'} sound could not be loaded. Try enabling sounds again.`)
    }
  }

  async function prepare() {
    let timeout: number | undefined
    try {
      const timedOut = new Promise<false>(resolveTimeout => { timeout = window.setTimeout(() => resolveTimeout(false), 2500) })
      const started = await Promise.race([running, timedOut, stopped.then(() => false)])
      if (closed || !started) throw new Error('The browser could not activate match sounds. Try enabling them again.')
      window.clearTimeout(timeout)
      timeout = window.setTimeout(() => downloads.abort(), 5000)
      const decoded = await Promise.race([Promise.all([load('start'), load('finish')]), stopped.then(() => null)])
      if (!decoded || closed) throw new Error('Match sound setup was cancelled.')
      const [start, finish] = decoded
      buffers = { start, finish }
    } finally {
      window.clearTimeout(timeout)
    }
  }

  const ready = new Promise<void>((resolve, reject) => {
    const fail = (error: unknown) => {
      close()
      reject(error)
    }
    if (!exclusive || !locks) {
      prepare().then(resolve, fail)
      return
    }
    // Only one Scoring tab supplies sound for the venue.
    void locks.request('ftc-score-tracker:match-audio', { ifAvailable: true }, async lock => {
      if (!lock) throw new Error('Match sounds are already enabled in another Scoring tab.')
      await prepare()
      resolve()
      await stopped
    }).catch(fail)
  })

  return {
    ready,
    close,
    play(cue: Cue) {
      if (closed || !buffers || context.state !== 'running') return false
      if (cue === 'start' || cue === 'finish') {
        const source = context.createBufferSource()
        source.buffer = buffers[cue]
        source.connect(context.destination)
        source.onended = () => source.disconnect()
        source.start()
        return true
      }

      const tone = TONES[cue]
      tone.notes.forEach((frequency, index) => {
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        const begin = context.currentTime + .015 + index * tone.length
        const end = begin + tone.length
        oscillator.type = tone.type
        oscillator.frequency.value = frequency
        gain.gain.setValueAtTime(0, begin)
        gain.gain.linearRampToValueAtTime(tone.volume, begin + .018)
        gain.gain.linearRampToValueAtTime(0, end)
        oscillator.connect(gain).connect(context.destination)
        oscillator.onended = () => {
          oscillator.disconnect()
          gain.disconnect()
        }
        oscillator.start(begin)
        oscillator.stop(end)
      })
      return true
    },
  }
}
