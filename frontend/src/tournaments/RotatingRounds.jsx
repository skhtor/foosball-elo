import { playerNamesById, teamName } from './format'

// Every rotating partners round so far, latest first. Games open the score
// dialog to correct or undo them.
function RotatingRounds({ tournament, onSelectMatch }) {
  const t = tournament
  const names = playerNamesById(t)
  const games = t.rotating_matches || []
  const rounds = [...new Set(games.map((m) => m.round))].sort((x, y) => y - x)

  if (rounds.length === 0) return <p className="muted">No rounds drawn yet.</p>

  return (
    <div className="rounds">
      {rounds.map((round) => {
        const sitting = (t.rotating_sits_out || []).find((s) => s.round === round)
        return (
          <section key={round} className="round" aria-labelledby={`round-${round}`}>
            <h3 id={`round-${round}`}>Round {round}</h3>
            <ul className="match-list">
              {games
                .filter((m) => m.round === round)
                .map((m) => {
                  const text = m.game_id
                    ? `${teamName(m.team_a)} ${m.score_a}–${m.score_b} ${teamName(m.team_b)}`
                    : `${teamName(m.team_a)} vs ${teamName(m.team_b)}`
                  const body = (
                    <>
                      <span className="muted">Table {m.court + 1}</span>
                      <span>{text}</span>
                    </>
                  )
                  return (
                    <li key={m.id}>
                      {onSelectMatch && m.game_id ? (
                        <button type="button" className="match-list-item" aria-label={`${m.label}: ${text}`} onClick={() => onSelectMatch(m.id)}>
                          {body}
                        </button>
                      ) : (
                        <div className="match-list-item">{body}</div>
                      )}
                    </li>
                  )
                })}
            </ul>
            {sitting && <p className="muted">Sat out: {sitting.player_ids.map((id) => names[id]).join(', ')}</p>}
          </section>
        )
      })}
    </div>
  )
}

export default RotatingRounds
