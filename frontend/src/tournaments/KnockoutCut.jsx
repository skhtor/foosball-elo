import { namesById } from './format'
import StandingsTable from './StandingsTable'

// Shown when the round robin of a round robin + knockout event is complete:
// the final table with the cut line, the knockout pairings, and the button that
// starts the knockout. Nothing changes until the organizer presses it.
function KnockoutCut({ tournament, readOnly, busy, onStart }) {
  const names = namesById(tournament)
  const p = tournament.knockout_preview

  return (
    <section className="cut" aria-labelledby="cut-title">
      <h2 id="cut-title">Round robin complete</h2>
      <StandingsTable tournament={tournament} />

      {p?.ready ? (
        <>
          <h3>Knockout</h3>
          <ul className="pairings">
            {p.pairings.map((pr, i) => (
              <li key={i}>
                {pr.entrant_b ? `${names[pr.entrant_a]} vs ${names[pr.entrant_b]}` : `${names[pr.entrant_a]} has a bye`}
              </li>
            ))}
          </ul>
          {!readOnly && (
            <button type="button" className="btn btn-primary btn-wide" onClick={onStart} disabled={busy}>
              Start knockout
            </button>
          )}
        </>
      ) : (
        <p role="note" className="notice">
          {p?.tied_entrant_ids?.length
            ? `${p.tied_entrant_ids.map((id) => names[id]).join(', ')} are tied for the last knockout place. Add scores to their games to break the tie.`
            : p?.blocked}
        </p>
      )}
    </section>
  )
}

export default KnockoutCut
