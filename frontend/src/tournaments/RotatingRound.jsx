import { useId, useState } from 'react'
import { playerNamesById, teamName } from './format'
import GameClock from './GameClock'
import LiveScore from './LiveScore'

// The current rotating partners round: one card per table with both scores
// entered right there, because points are goals scored. Finishing the last
// game draws the next round on the server.
function RotatingRound({ tournament, readOnly, busy, onSave, onSelectMatch, now, offset, onClock, onTap }) {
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
              <GameCard
                tournament={t}
                match={m}
                readOnly={readOnly}
                busy={busy}
                onSave={onSave}
                now={now}
                offset={offset}
                onClock={(action) => onClock(m.id, action)}
                onTap={(team, delta) => onTap(m.id, team, delta)}
              />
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

// Goals are counted with the +1 / −1 buttons; saving records the tally.
function GameCard({ tournament, match, readOnly, busy, onSave, now, offset, onClock, onTap }) {
  const id = useId()
  const [error, setError] = useState('')
  const titleId = `${id}-title`
  const a = match.live_score_a || 0
  const b = match.live_score_b || 0

  const tap = (team, delta) => {
    setError('')
    onTap(team, delta)
  }

  const save = async () => {
    setError('')
    const failed = await onSave(match, { score_a: a, score_b: b })
    if (failed) setError(failed)
  }

  return (
    <div className="rotating-game" role="group" aria-labelledby={titleId}>
      <h3 id={titleId} className="muted rotating-table">Table {match.court + 1}</h3>
      <p className="rotating-teams">
        <span>{teamName(match.team_a)}</span>
        <span className="vs">vs</span>
        <span>{teamName(match.team_b)}</span>
      </p>
      {tournament.game_minutes && (
        <GameClock tournament={tournament} match={match} now={now} offset={offset} readOnly={readOnly} busy={busy} onAction={onClock} />
      )}
      <LiveScore
        nameA={teamName(match.team_a)}
        nameB={teamName(match.team_b)}
        scoreA={a}
        scoreB={b}
        readOnly={readOnly}
        onTap={tap}
      />
      {!readOnly && (
        <>
          {error && <p role="alert" className="form-error">{error}</p>}
          <button type="button" className="btn btn-primary btn-wide" disabled={busy || a === b} onClick={save}>
            Save table {match.court + 1}: {a}–{b}
          </button>
          {a === b && <p className="muted">{a === 0 ? 'Tap +1 for each goal.' : "Scores can't be tied; play on."}</p>}
        </>
      )}
    </div>
  )
}

export default RotatingRound
