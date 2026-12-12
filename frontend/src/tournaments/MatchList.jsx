import { resultText } from './format'

// Played matches, newest first. Each opens the match dialog.
function MatchList({ tournament, onSelectMatch }) {
  const played = tournament.matches
    .filter((m) => m.game_id)
    .sort((x, y) => new Date(y.played_at) - new Date(x.played_at) || y.id - x.id)

  if (played.length === 0) return <p className="muted">No games played yet.</p>

  return (
    <ul className="match-list">
      {played.map((m) => (
        <li key={m.id}>
          {onSelectMatch ? (
            <button type="button" className="match-list-item" onClick={() => onSelectMatch(m.id)}>
              <span className="muted">{m.label}</span>
              <span>{resultText(tournament, m)}</span>
            </button>
          ) : (
            <div className="match-list-item">
              <span className="muted">{m.label}</span>
              <span>{resultText(tournament, m)}</span>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

export default MatchList
