import { TIEBREAK_LABELS } from './format'

// Rotating partners table, ranked per player. Points are the goals a player's
// teams scored. With a final, a line goes under the last player who makes it.
function PlayerStandingsTable({ tournament, settled = false, alwaysTable = false }) {
  const rows = tournament.player_standings || []
  const cut = tournament.advance_count || null

  if (rows.length === 0) return null

  // Nobody has played: a list of players, not a ranking.
  if (!alwaysTable && rows.every((r) => r.played === 0)) {
    return (
      <div className="table-wrap">
        <ul className="entrant-list" aria-label="Players">
          {rows.map((r) => (
            <li key={r.player_id}>{r.name}</li>
          ))}
        </ul>
        <p className="muted">Rankings start after the first round. Points are goals scored by your team.</p>
      </div>
    )
  }

  return (
    <div className="table-wrap">
      <table className="standings">
        <caption className="visually-hidden">Player table</caption>
        <thead>
          <tr>
            <th scope="col" className="rank">#</th>
            <th scope="col">Player</th>
            <th scope="col" className="num">P</th>
            <th scope="col" className="num">W</th>
            <th scope="col" className="num">Pts</th>
            <th scope="col" className="num">+/-</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const through = settled && r.qualifies
            const extra = [r.tiebreak ? TIEBREAK_LABELS[r.tiebreak] : '', r.sat_out > 0 ? `Sat out ${r.sat_out}` : ''].filter(Boolean)
            return (
              <tr key={r.player_id} className={cut && i === cut - 1 && cut < rows.length ? 'cut-line' : undefined}>
                <td className="rank">{r.rank}</td>
                <th scope="row">
                  <span className="team-name">{r.name}</span>
                  {(through || extra.length > 0) && (
                    <span className="team-notes">
                      {through && <span className="qualifies">In the final</span>}
                      {through && extra.length > 0 && ' · '}
                      {extra.join(' · ')}
                    </span>
                  )}
                </th>
                <td className="num">{r.played}</td>
                <td className="num">{r.wins}</td>
                <td className="num">{r.points}</td>
                <td className="num">{formatDiff(r.point_difference)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="muted">Pts are goals scored by your team. Sitting out scores 0.</p>
      {cut && <p className="muted">Top {cut} play the final.</p>}
    </div>
  )
}

function formatDiff(n) {
  return n > 0 ? `+${n}` : `${n}`
}

export default PlayerStandingsTable
