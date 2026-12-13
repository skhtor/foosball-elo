import { useId, useState } from 'react'
import { playerNamesById, teamName } from './format'
import { parseRequiredScores } from './scores'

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

function GameCard({ match, readOnly, busy, onSave }) {
  const id = useId()
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [error, setError] = useState('')
  const titleId = `${id}-title`

  const submit = async (e) => {
    e.preventDefault()
    const { scores, error: problem } = parseRequiredScores(a, b)
    if (problem) return setError(problem)
    setError('')
    const failed = await onSave(match, scores)
    if (failed) setError(failed)
  }

  const teams = (
    <p className="rotating-teams">
      <span>{teamName(match.team_a)}</span>
      <span className="vs">vs</span>
      <span>{teamName(match.team_b)}</span>
    </p>
  )

  if (readOnly) {
    return (
      <div className="rotating-game" aria-labelledby={titleId}>
        <h3 id={titleId} className="muted rotating-table">Table {match.court + 1}</h3>
        {teams}
      </div>
    )
  }

  return (
    <form className="rotating-game" onSubmit={submit} aria-labelledby={titleId} noValidate>
      <h3 id={titleId} className="muted rotating-table">Table {match.court + 1}</h3>
      {teams}
      <div className="score-fields">
        <div className="field">
          <label htmlFor={`${id}-a`}>{teamName(match.team_a)} score</label>
          <input id={`${id}-a`} type="number" inputMode="numeric" min="0" value={a} onChange={(e) => setA(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-b`}>{teamName(match.team_b)} score</label>
          <input id={`${id}-b`} type="number" inputMode="numeric" min="0" value={b} onChange={(e) => setB(e.target.value)} />
        </div>
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <button type="submit" className="btn btn-primary btn-wide" disabled={busy}>
        Save table {match.court + 1}
      </button>
    </form>
  )
}

export default RotatingRound
