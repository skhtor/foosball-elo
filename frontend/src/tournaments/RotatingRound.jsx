import { useId, useState } from 'react'
import { playerNamesById, teamName } from './format'

// The current rotating partners round: one card per table with both scores
// entered right there, because points are goals scored. Finishing the last
// game draws the next round on the server.
function RotatingRound({ tournament, readOnly, busy, onSave, onSelectMatch }) {
  const t = tournament
  const round = t.current_round
  const games = (t.rotating_matches || []).filter((m) => m.round === round)
  const names = playerNamesById(t)
  const sitting = (t.rotating_sits_out || []).find((s) => s.round === round)
  const left = games.filter((m) => !m.game_id).length

  if (games.length === 0 || left === 0) return null

  return (
    <section className="next-up" aria-labelledby="round-title">
      <h2 id="round-title" className="next-up-title">Round {round} of {t.rounds}</h2>
      <p className="muted">
        {left === games.length ? 'New partners this round.' : `${left} of ${games.length} game${games.length === 1 ? '' : 's'} still to play.`}
        {round < t.rounds ? ' The next round is drawn when this one is finished.' : ' This is the last round.'}
      </p>

      <ul className="rotating-games">
        {games.map((m) => (
          <li key={m.id}>
            {m.game_id ? (
              <PlayedGame match={m} onSelect={readOnly ? null : onSelectMatch} />
            ) : (
              <GameCard match={m} readOnly={readOnly} busy={busy} onSave={onSave} />
            )}
          </li>
        ))}
      </ul>

      {sitting && (
        <p className="muted">
          {sitting.player_ids.map((id) => names[id]).join(', ')} {sitting.player_ids.length === 1 ? 'sits' : 'sit'} out this round.
        </p>
      )}
    </section>
  )
}

function PlayedGame({ match, onSelect }) {
  const body = (
    <>
      <span className="muted">Table {match.court + 1}</span>
      <span>{teamName(match.team_a)} {match.score_a}–{match.score_b} {teamName(match.team_b)}</span>
    </>
  )
  return onSelect ? (
    <button type="button" className="match-list-item" onClick={() => onSelect(match.id)}>{body}</button>
  ) : (
    <div className="match-list-item">{body}</div>
  )
}

// Goals are counted on this phone with +1 / −1, then Submit saves the score.
// Submit stays disabled while the score is level: games can't be drawn.
function GameCard({ match, readOnly, busy, onSave }) {
  const id = useId()
  const [a, setA] = useState(0)
  const [b, setB] = useState(0)
  const [error, setError] = useState('')
  const titleId = `${id}-title`
  const nameA = teamName(match.team_a)
  const nameB = teamName(match.team_b)

  const submit = async () => {
    setError('')
    const failed = await onSave(match, { score_a: a, score_b: b })
    if (failed) setError(failed)
  }

  const side = (name, score, set) => (
    <div className="tally-side">
      <span className="tally-name">{name}</span>
      <span className="tally-score" aria-live="polite" aria-label={`${name} ${score}`}>{score}</span>
      {!readOnly && (
        <div className="tally-buttons">
          <button type="button" className="btn btn-secondary btn-tally" aria-label={`${name} minus 1`} disabled={score === 0} onClick={() => set(score - 1)}>
            −1
          </button>
          <button type="button" className="btn btn-primary btn-tally" aria-label={`${name} plus 1`} onClick={() => set(score + 1)}>
            +1
          </button>
        </div>
      )}
    </div>
  )

  return (
    <div className="rotating-game" role="group" aria-labelledby={titleId}>
      <h3 id={titleId} className="muted rotating-table">Table {match.court + 1}</h3>
      <p className="rotating-teams">
        <span>{nameA}</span>
        <span className="vs">vs</span>
        <span>{nameB}</span>
      </p>
      {!readOnly && (
        <>
          <div className="tally">
            {side(nameA, a, setA)}
            {side(nameB, b, setB)}
          </div>
          {error && <p role="alert" className="form-error">{error}</p>}
          <button type="button" className="btn btn-primary btn-wide" disabled={busy || a === b} onClick={submit}>
            Submit
          </button>
          {a === b && <p className="muted">{a === 0 ? 'Tap +1 for each goal.' : "Scores can't be tied; play on."}</p>}
        </>
      )}
    </div>
  )
}

export default RotatingRound
