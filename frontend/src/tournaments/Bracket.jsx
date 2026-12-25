import { useState } from 'react'
import useMediaQuery from '../hooks/useMediaQuery'
import { knockoutRounds, namesById, roundTitle, slotPlaceholder } from './format'

// Knockout bracket. From tablet width up it shows every round side by side;
// on a phone it shows one round at a time with arrows between rounds.
function Bracket({ tournament, onSelectMatch, flat = false }) {
  const phoneWidth = useMediaQuery('(max-width: 599px)')
  // flat: always every round side by side, never the pager buttons (the TV view).
  const isPhone = phoneWidth && !flat
  const total = knockoutRounds(tournament)
  const rounds = Array.from({ length: total }, (_, i) => i + 1)
  const knockout = tournament.matches.filter((m) => m.stage === 'knockout')

  // Open on the earliest round that still has something to play.
  const current = rounds.find((r) => knockout.some((m) => m.round === r && !m.winner)) || total
  const [shown, setShown] = useState(current)

  if (total === 0) {
    return <p className="muted">The bracket appears once the knockout starts.</p>
  }

  const column = (round, showTitle = true) => (
    <section className="bracket-round" key={round} aria-label={roundTitle(round, total)}>
      {showTitle && <h3 className="bracket-round-title">{roundTitle(round, total)}</h3>}
      <ol className="bracket-matches">
        {knockout
          .filter((m) => m.round === round)
          .map((m) => (
            <li key={m.id}>
              <MatchBox tournament={tournament} match={m} onSelect={onSelectMatch} />
            </li>
          ))}
      </ol>
    </section>
  )

  if (!isPhone) {
    return <div className="bracket">{rounds.map((r) => column(r))}</div>
  }

  const round = Math.min(shown, total)
  return (
    <div className="bracket-pager">
      <div className="pager-controls">
        <button type="button" className="btn btn-secondary" onClick={() => setShown(round - 1)} disabled={round <= 1} aria-label="Previous round">
          ‹
        </button>
        <span aria-live="polite">
          {roundTitle(round, total)} <span className="muted">({round} of {total})</span>
        </span>
        <button type="button" className="btn btn-secondary" onClick={() => setShown(round + 1)} disabled={round >= total} aria-label="Next round">
          ›
        </button>
      </div>
      {column(round, false)}
    </div>
  )
}

function MatchBox({ tournament, match, onSelect }) {
  const names = namesById(tournament)
  const row = (id, side) => {
    const won = match.winner && match.winner === id
    const name = id ? names[id] : slotPlaceholder(tournament, match, side)
    const score = match.score_recorded ? (side === 'a' ? match.score_a : match.score_b) : null
    return (
      <span className={`match-row${won ? ' match-row-won' : ''}${id ? '' : ' muted'}`}>
        <span className="match-name">{name}</span>
        {score !== null && <span className="match-score">{score}</span>}
        {won && <span className="match-won">✓ won</span>}
      </span>
    )
  }

  const body = (
    <>
      <span className="match-label">{match.label}</span>
      {row(match.entrant_a, 'a')}
      {match.bye ? <span className="match-row muted">Bye</span> : row(match.entrant_b, 'b')}
    </>
  )

  const clickable = onSelect && !match.bye && match.entrant_a && match.entrant_b
  if (!clickable) {
    return <div className="match-box">{body}</div>
  }
  return (
    <button type="button" className="match-box match-box-button" onClick={() => onSelect(match.id)}>
      {body}
    </button>
  )
}

export default Bracket
