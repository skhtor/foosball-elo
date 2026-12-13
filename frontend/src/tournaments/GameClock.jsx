import { useEffect, useRef } from 'react'
import { beep, elapsedMs, formatClock, remainingMs, unlockSound } from './clock'

const WARNING_MS = 60_000

// Countdown for one game, shown when the tournament has a time limit.
// Organizers get Start / Pause / Resume / Reset and the alerts: one beep at a
// minute left, three at time's up. Time's up is only a signal; the score is
// entered as usual.
function GameClock({ tournament, match, now, offset, readOnly, busy, onAction }) {
  const minutes = tournament.game_minutes
  const clock = match.clock
  const left = clock ? remainingMs(minutes, elapsedMs(clock, tournament.server_time, offset, now)) : minutes * 60_000
  const state = !clock ? 'idle' : clock.running ? 'running' : 'paused'
  const up = clock && left <= 0
  const warning = clock && !up && left <= WARNING_MS

  // Alert once when the time left crosses a minute and zero, on screens that
  // can control the clock (spectators stay quiet).
  const prev = useRef(left)
  useEffect(() => {
    const before = prev.current
    prev.current = left
    if (readOnly || state !== 'running') return
    if (before > 0 && left <= 0) beep(3)
    else if (before > WARNING_MS && left <= WARNING_MS) beep(1)
  }, [left, readOnly, state])

  const act = (action) => {
    if (action === 'start' || action === 'resume') unlockSound()
    onAction(action)
  }

  return (
    <div className={`game-clock${up ? ' game-clock-up' : warning ? ' game-clock-warning' : ''}`}>
      <p className="game-clock-time" role="timer" aria-label={up ? "Time's up" : `Time left ${formatClock(left)}`}>
        <span aria-hidden="true" className={up ? 'game-clock-label' : undefined}>{up ? "Time's up" : formatClock(left)}</span>
        {up && <span className="game-clock-over" aria-hidden="true"> {formatClock(left)}</span>}
        {state === 'paused' && <span className="game-clock-state"> Paused</span>}
      </p>
      {!readOnly && (
        <div className="game-clock-buttons">
          {state === 'idle' && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => act('start')}>
              Start {minutes} min
            </button>
          )}
          {state === 'running' && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => act('pause')}>Pause</button>
          )}
          {state === 'paused' && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => act('resume')}>Resume</button>
          )}
          {state !== 'idle' && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => act('reset')}>Reset</button>
          )}
        </div>
      )}
    </div>
  )
}

export default GameClock
