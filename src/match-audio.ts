import type { AppState } from './domain.ts'

type MatchCue = 'start' | 'finish'
type Cue = MatchCue | 'enabled'

const audioFiles = {
  start: new URL('./assets/ftc_match_start.mp3', import.meta.url),
  finish: new URL('./assets/ftc_match_end.mp3', import.meta.url),
}

export function matchCue(before: AppState, after: AppState): MatchCue | null {
  if (before.generation !== after.generation) return null
  const previous = before.current
  const current = after.current
  const sameMatch = previous.id === current.id
  if (current.timer.status === 'finished' && (!sameMatch || previous.timer.status !== 'finished')) return 'finish'
  if (current.startedAt !== null && (!sameMatch || previous.startedAt === null)) return 'start'
  return null
}

export function openMatchAudio() {
  const locks = navigator.locks
  if (!locks || typeof window.AudioContext !== 'function') {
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

  // Only one Scoring tab supplies sound for the venue.
  const ready = new Promise<void>((resolve, reject) => {
    void locks.request('ftc-score-tracker:match-audio', { ifAvailable: true }, async lock => {
      if (!lock) throw new Error('Match sounds are already enabled in another Scoring tab.')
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
        resolve()
      } finally {
        window.clearTimeout(timeout)
      }
      await stopped
    }).catch(error => {
      close()
      reject(error)
    })
  })

  return {
    ready,
    close,
    play(cue: Cue) {
      if (closed || !buffers || context.state !== 'running') return false
      if (cue !== 'enabled') {
        const source = context.createBufferSource()
        source.buffer = buffers[cue]
        source.connect(context.destination)
        source.onended = () => source.disconnect()
        source.start()
        return true
      }

      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const begin = context.currentTime + .015
      const end = begin + .09
      oscillator.type = 'triangle'
      oscillator.frequency.value = 660
      gain.gain.setValueAtTime(0, begin)
      gain.gain.linearRampToValueAtTime(.16, begin + .018)
      gain.gain.linearRampToValueAtTime(0, end)
      oscillator.connect(gain).connect(context.destination)
      oscillator.onended = () => {
        oscillator.disconnect()
        gain.disconnect()
      }
      oscillator.start(begin)
      oscillator.stop(end)
      return true
    },
  }
}
