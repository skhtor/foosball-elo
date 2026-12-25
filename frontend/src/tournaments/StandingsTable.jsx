import { TIEBREAK_LABELS, namesById } from './format'

// Round robin table. For round robin + knockout events it draws a line under
// the last team that goes through.
function StandingsTable({ tournament, alwaysTable = false }) {
  const names = namesById(tournament)
  const rows = tournament.standings || []
  const cut = tournament.format === 'round_robin_knockout' ? tournament.advance_count : null
  const anyUnscored = rows.some((r) => r.unscored > 0)
  const anyScored = rows.some((r) => r.score_for > 0 || r.score_against > 0)
  const anyTiebreak = rows.some((r) => r.tiebreak)
  // Only say who is through once it's settled.
  const settled = tournament.stage === 'knockout' || Boolean(tournament.knockout_preview?.ready)

  if (rows.length === 0) return null

  // Nobody has played: a list of entrants, not a ranking.
  if (!alwaysTable && rows.every((r) => r.played === 0)) {
    return (
      <div className="table-wrap">
        <ul className="entrant-list" aria-label="Teams">
          {rows.map((r) => (
            <li key={r.entrant_id}>{names[r.entrant_id]}</li>
          ))}
        </ul>
        <p className="muted">
          Rankings start after the first match.{cut ? ` Top ${cut} go through to the knockout.` : ''}
        </p>
      </div>
    )
  }

  return (
    <div className="table-wrap">
      <table className="standings">
        <caption className="visually-hidden">Round robin table</caption>
        <thead>
          <tr>
            <th scope="col" className="rank">#</th>
            <th scope="col">Team</th>
            <th scope="col" className="num">P</th>
            <th scope="col" className="num">W</th>
            <th scope="col" className="num">L</th>
            <th scope="col" className="num">+/-</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.entrant_id} className={cut && i === cut - 1 ? 'cut-line' : undefined}>
              <td className="rank">{r.rank}</td>
              <th scope="row">
                <span className="team-name">{names[r.entrant_id]}</span>
                {(settled && r.qualifies) || (anyTiebreak && r.tiebreak) ? (
                  <span className="team-notes">
                    {settled && r.qualifies && <span className="qualifies">Through</span>}
                    {settled && r.qualifies && r.tiebreak && ' · '}
                    {r.tiebreak && `${TIEBREAK_LABELS[r.tiebreak]}`}
                  </span>
                ) : null}
              </th>
              <td className="num">{r.played}</td>
              <td className="num">{r.wins}</td>
              <td className="num">{r.losses}</td>
              <td className="num">{anyScored ? formatDiff(r.score_difference) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {cut && <p className="muted">Top {cut} go through to the knockout.</p>}
      {anyUnscored && <p className="muted">Results entered without a score don't count towards +/-.</p>}
    </div>
  )
}

function formatDiff(n) {
  return n > 0 ? `+${n}` : `${n}`
}

export default StandingsTable
