import { useState } from 'react'
import { matchById, namesById } from './format'
import GameClock from './GameClock'
import LiveScore from './LiveScore'

// The match to play now, with one tap per team to record the winner.
// Other matches that are also ready can be picked instead (two tables).
// With a time limit it shows the game clock; the live tally is always there,
// and a non-tied tally can be saved as the result in one tap.
function NextUp({ tournament, readOnly, busy, onRecord, now, offset, onClock, onTap }) {
  const names = namesById(tournament)
  const ready = tournament.next_match_ids.map((id) => matchById(tournament, id)).filter(Boolean)
  const [chosen, setChosen] = useState(null)

  if (ready.length === 0) return null
  const current = ready.find((m) => m.id === chosen) || ready[0]
  // Only the rest of this round: in a round robin every unplayed match is
  // ready, and listing all of them buries the page.
  const others = ready.filter((m) => m.id !== current.id && m.stage === current.stage && m.round === current.round)
  const then = !others.length && ready.find((m) => m.id !== current.id)

  const sitsOut =
    current.stage === 'round_robin' &&
    (tournament.sits_out || []).find((s) => s.round === current.round)

  return (
    <section className="next-up" aria-labelledby="next-up-title">
      <h2 id="next-up-title" className="next-up-title">Next up</h2>
      <p className="muted">{current.label}</p>
      <p className="next-up-teams">
        <span>{names[current.entrant_a]}</span>
        <span className="vs">vs</span>
        <span>{names[current.entrant_b]}</span>
      </p>

      {tournament.game_minutes && (
        <GameClock
          tournament={tournament}
          match={current}
          now={now}
          offset={offset}
          readOnly={readOnly}
          busy={busy}
          onAction={(action) => onClock(current.id, action)}
        />
      )}

      <LiveScore
        nameA={names[current.entrant_a]}
        nameB={names[current.entrant_b]}
        scoreA={current.live_score_a || 0}
        scoreB={current.live_score_b || 0}
        readOnly={readOnly}
        onTap={(team, delta) => onTap(current.id, team, delta)}
      />

      {!readOnly && tallyWinner(current) && (
        <button
          type="button"
          className="btn btn-primary btn-wide"
          disabled={busy}
          onClick={() => onRecord(current.id, tallyWinner(current), { score_a: current.live_score_a, score_b: current.live_score_b })}
        >
          Save {names[tallyWinner(current)]} won {Math.max(current.live_score_a, current.live_score_b)}–{Math.min(current.live_score_a, current.live_score_b)}
        </button>
      )}

      {!readOnly && (
        <div className="result-buttons">
          {[current.entrant_a, current.entrant_b].map((id) => (
            <button
              key={id}
              type="button"
              className="btn btn-primary btn-result"
              disabled={busy}
              onClick={() => onRecord(current.id, id)}
            >
              {names[id]} won
            </button>
          ))}
        </div>
      )}

      {sitsOut && <p className="muted">{names[sitsOut.entrant_id]} sits out this round.</p>}

      {then && <p className="muted">Then: {names[then.entrant_a]} vs {names[then.entrant_b]}</p>}

      {others.length > 0 && (
        <div className="also-ready">
          <h3>Also this round</h3>
          <ul>
            {others.map((m) => (
              <li key={m.id}>
                <span>{names[m.entrant_a]} vs {names[m.entrant_b]}</span>
                {!readOnly && (
                  <button type="button" className="btn btn-secondary" onClick={() => setChosen(m.id)}>
                    Play this next
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

// The team ahead on the live tally, or null when it is level.
function tallyWinner(m) {
  const a = m.live_score_a || 0
  const b = m.live_score_b || 0
  if (a === b) return null
  return a > b ? m.entrant_a : m.entrant_b
}

export default NextUp
