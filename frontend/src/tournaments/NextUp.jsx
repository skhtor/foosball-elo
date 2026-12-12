import { useState } from 'react'
import { matchById, namesById } from './format'

// The match to play now, with one tap per team to record the winner.
// Other matches that are also ready can be picked instead (two tables).
function NextUp({ tournament, readOnly, busy, onRecord }) {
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

export default NextUp
