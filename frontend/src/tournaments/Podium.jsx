import { podiumPlaces } from './format'

const ORDINALS = { 1: '1st', 2: '2nd', 3: '3rd' }

// The result of a finished tournament: first place large, then 2nd and 3rd.
// Places that don't exist (no 3rd place match) are not drawn.
function Podium({ tournament }) {
  const places = podiumPlaces(tournament)

  return (
    <section className="podium" aria-label="Result">
      {places.length === 0 && <p className="podium-none">Finished, with no result recorded.</p>}
      <ol className="podium-list">
        {places.map((p, i) => (
          <li key={`${p.place}-${i}`} className={`podium-place${p.place === 1 ? ' podium-first' : ''}`}>
            <span className="podium-rank">{ORDINALS[p.place]}</span>
            <span className="podium-name">{p.name}</span>
            {p.score && <span className="podium-score">{p.score}</span>}
          </li>
        ))}
      </ol>
    </section>
  )
}

export default Podium
