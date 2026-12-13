// Running tally for a game: +1 and −1 per team. The count lives on the server
// so every screen shows it; saving the result uses it as the score.
function LiveScore({ nameA, nameB, scoreA, scoreB, readOnly, onTap }) {
  const side = (team, name, score) => (
    <div className="live-side">
      <span className="live-name">{name}</span>
      <span className="live-score" aria-label={`${name} ${score}`}>{score}</span>
      {!readOnly && (
        <div className="live-buttons">
          <button type="button" className="btn btn-secondary btn-tally" aria-label={`${name} minus 1`} disabled={score === 0} onClick={() => onTap(team, -1)}>
            −1
          </button>
          <button type="button" className="btn btn-primary btn-tally" aria-label={`${name} plus 1`} onClick={() => onTap(team, 1)}>
            +1
          </button>
        </div>
      )}
    </div>
  )
  return (
    <div className="live" role="group" aria-label="Live score">
      {side('a', nameA, scoreA)}
      {side('b', nameB, scoreB)}
    </div>
  )
}

export default LiveScore
