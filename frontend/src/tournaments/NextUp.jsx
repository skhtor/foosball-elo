import { useEffect, useRef, useState } from 'react'
import Disclosure from '../components/Disclosure'
import ScoreForm from '../components/ScoreForm'
import { matchById, namesById } from './format'

// How many other ready matches show before the rest go behind "Show N more".
const VISIBLE_OTHERS = 2

// The match to play now, with both scores entered right in the card; the higher
// score wins. Other matches that are also ready can be picked instead (two tables).
//
// The form is keyed by the match id, so typed scores never carry over to a
// different match (another device recorded this one, or the bracket moved on).
// When that throws away typed input, a note says so.
function NextUp({ tournament, readOnly, busy, onRecord }) {
  const names = namesById(tournament)
  const ready = tournament.next_match_ids.map((id) => matchById(tournament, id)).filter(Boolean)
  const [chosen, setChosen] = useState(null)
  const [changed, setChanged] = useState(false)
  const typed = useRef(false)
  const shownId = useRef(null)
  const currentId = (ready.find((m) => m.id === chosen) || ready[0])?.id ?? null

  useEffect(() => {
    if (shownId.current !== null && shownId.current !== currentId) {
      setChanged(typed.current)
      typed.current = false
    }
    shownId.current = currentId
  }, [currentId])

  if (ready.length === 0) return null
  const current = ready.find((m) => m.id === currentId)
  // Only the rest of this round: in a round robin every unplayed match is
  // ready, and listing all of them buries the page.
  const others = ready.filter((m) => m.id !== current.id && m.stage === current.stage && m.round === current.round)
  const then = !others.length && ready.find((m) => m.id !== current.id)

  const sitsOut =
    current.stage === 'round_robin' &&
    (tournament.sits_out || []).find((s) => s.round === current.round)

  const renderOther = (m) => (
    <li key={m.id}>
      <span>{names[m.entrant_a]} vs {names[m.entrant_b]}</span>
      {!readOnly && (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            typed.current = false
            setChosen(m.id)
          }}
        >
          Play this next
        </button>
      )}
    </li>
  )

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
        <div
          onInput={() => {
            typed.current = true
            setChanged(false)
          }}
        >
          <ScoreForm
            key={current.id}
            className="next-up-form"
            sides={[{ label: names[current.entrant_a] }, { label: names[current.entrant_b] }]}
            busy={busy}
            onSubmit={async (scores) => {
              typed.current = false
              const failed = await onRecord(current, scores)
              if (failed) typed.current = true
              return failed
            }}
          />
          <p className="muted" aria-live="polite">{changed ? 'Next match changed. Enter its score.' : ''}</p>
        </div>
      )}

      {sitsOut && <p className="muted">{names[sitsOut.entrant_id]} sits out this round.</p>}

      {then && <p className="muted">Then: {names[then.entrant_a]} vs {names[then.entrant_b]}</p>}

      {others.length > 0 && (
        <div className="also-ready">
          <h3>Also this round</h3>
          <ul>
            {others.slice(0, VISIBLE_OTHERS).map(renderOther)}
          </ul>
          {others.length > VISIBLE_OTHERS && (
            <Disclosure summary={`Show ${others.length - VISIBLE_OTHERS} more`}>
              <ul>{others.slice(VISIBLE_OTHERS).map(renderOther)}</ul>
            </Disclosure>
          )}
        </div>
      )}
    </section>
  )
}

export default NextUp
