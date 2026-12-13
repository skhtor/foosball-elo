import { useId } from 'react'
import ScoreForm from '../components/ScoreForm'
import { playerNamesById, teamName } from './format'

// The current rotating partners round: one card per table with both scores
// entered right there, because points are goals scored. Saved tables shrink to
// one line with an Edit action. Finishing the last
// game draws the next round on the server.
function RotatingRound({ tournament, readOnly, busy, onSave, onSelectMatch }) {
  const t = tournament
  const round = t.current_round
  const games = (t.rotating_matches || []).filter((m) => m.round === round)
  const names = playerNamesById(t)
  const sitting = (t.rotating_sits_out || []).find((s) => s.round === round)
  const saved = games.filter((m) => m.game_id).length
  const left = games.length - saved

  if (games.length === 0 || left === 0) return null

  return (
    <section className="next-up" aria-labelledby="round-title">
      <h2 id="round-title" className="next-up-title">Round {round} of {t.rounds}</h2>
      <p className="muted">
        {saved} of {games.length} tables saved.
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
  return (
    <div className="rotating-saved">
      <span className="rotating-saved-text">
        Table {match.court + 1}: {teamName(match.team_a)} {match.score_a}–{match.score_b} {teamName(match.team_b)}
      </span>
      <span className="rotating-saved-status"><span aria-hidden="true">✓ </span>Saved</span>
      {onSelect && (
        <button type="button" className="btn btn-secondary btn-small" aria-label={`Edit table ${match.court + 1}`} onClick={() => onSelect(match.id)}>
          Edit
        </button>
      )}
    </div>
  )
}

function GameCard({ match, readOnly, busy, onSave }) {
  const id = useId()
  const titleId = `${id}-title`

  const teams = (
    <p className="rotating-teams">
      <span>{teamName(match.team_a)}</span>
      <span className="vs">vs</span>
      <span>{teamName(match.team_b)}</span>
    </p>
  )

  return (
    <div className="rotating-game" role="group" aria-labelledby={titleId}>
      <h3 id={titleId} className="muted rotating-table">Table {match.court + 1}</h3>
      {teams}
      {!readOnly && (
        <ScoreForm
          sides={[{ label: teamName(match.team_a) }, { label: teamName(match.team_b) }]}
          submitLabel={`Save table ${match.court + 1}`}
          busy={busy}
          onSubmit={(scores) => onSave(match, scores)}
        />
      )}
    </div>
  )
}

export default RotatingRound
