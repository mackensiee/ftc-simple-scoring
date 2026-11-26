import { useEffect, useRef, useState } from 'react'
import type { AppState } from './domain.ts'
import { matchCue, openMatchAudio } from './match-audio.ts'

export function MatchSoundControl({ state, disabled }: { state: AppState; disabled: boolean }) {
  const audio = useRef<ReturnType<typeof openMatchAudio> | null>(null)
  const previous = useRef(state)
  const [status, setStatus] = useState<'off' | 'enabling' | 'on'>('off')
  const [error, setError] = useState('')

  useEffect(() => {
    function stopAudio() {
      audio.current?.close()
      audio.current = null
    }
    function unloadAudio() {
      stopAudio()
      setStatus('off')
    }
    window.addEventListener('pagehide', unloadAudio)
    return () => {
      window.removeEventListener('pagehide', unloadAudio)
      stopAudio()
    }
  }, [])

  useEffect(() => {
    const cue = matchCue(previous.current, state)
    previous.current = state
    const output = audio.current
    if (status !== 'on' || !cue || !output || output.play(cue)) return
    output.close()
    audio.current = null
    setStatus('off')
    setError('Sound playback was interrupted. Enable sounds again in this tab.')
  }, [state, status])

  async function toggleSounds() {
    setError('')
    if (audio.current) {
      audio.current.close()
      audio.current = null
      setStatus('off')
      return
    }

    let output
    try {
      output = openMatchAudio()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Match sounds could not be enabled.')
      return
    }

    audio.current = output
    setStatus('enabling')
    try {
      await output.ready
      if (audio.current !== output) return
      if (!output.play('enabled')) throw new Error('Sound playback was interrupted. Try enabling sounds again.')
      setStatus('on')
    } catch (error) {
      if (audio.current !== output) return
      output.close()
      audio.current = null
      setStatus('off')
      setError(error instanceof Error ? error.message : 'Match sounds could not be enabled.')
    }
  }

  return (
    <>
      <button className="button" type="button" onClick={() => void toggleSounds()} disabled={disabled && status === 'off'}>
        {status === 'on' ? 'Mute sounds' : status === 'enabling' ? 'Cancel sound setup' : 'Enable sounds'}
      </button>
      {error && <p className="sound-error inline-error" role="alert">{error}</p>}
    </>
  )
}
