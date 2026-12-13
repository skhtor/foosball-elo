import { playerNamesById, teamName } from './format'
import PlayerStandingsTable from './PlayerStandingsTable'

// Shown when every rotating partners round is played and the event has a
// final: the table with the cut line, the final's teams (paired in blocks of 4:
// 1st+4th v 2nd+3rd) and the button that starts it.
function FinalCut({ tournament, readOnly, busy, onStart }) {
  const t = tournament
  const p = t.final_preview
  const names = playerNamesById(t)
  const size = t.advance_count

  return (
    <section className="cut" aria-labelledby="cut-title">
      <h2 id="cut-title">All rounds played</h2>
      <PlayerStandingsTable tournament={t} settled={Boolean(p?.ready)} />

      {p?.ready ? (
        <>
          <h3>Final: top {size}</h3>
          <p className="muted">Teams are 1st + 4th and 2nd + 3rd in each group of four.</p>
          <ul className="pairings">
            {p.matches.map((m, i) => (
              <li key={i}>{teamName(m.team_a)} vs {teamName(m.team_b)}</li>
            ))}
          </ul>
          {!readOnly && (
            <button type="button" className="btn btn-primary btn-wide" onClick={onStart} disabled={busy}>
              Start final
            </button>
          )}
        </>
      ) : (
        <p role="note" className="notice">
          {p?.tied_player_ids?.length
            ? `${p.tied_player_ids.map((id) => names[id]).join(', ')} are tied for the last place in the final. Correct a score, or add a round to break the tie.`
            : p?.blocked}
        </p>
      )}
    </section>
  )
}

export default FinalCut
