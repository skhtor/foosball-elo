import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Navigation from '../Navigation'
import ErrorBanner from '../components/ErrorBanner'
import { errorMessage, get, post } from '../api'
import { FORMAT_LABELS, defaultTournamentName } from './format'
import { suggestBalancedTeams, teamAverage } from './teams'
import '../tournaments.css'

const LAST_FORMAT_KEY = 'foosball_last_tournament_format'
const LAST_TYPE_KEY = 'foosball_last_tournament_type'

// Setup in steps:  details -> players -> (doubles) teams -> create
function NewTournament() {
  const navigate = useNavigate()
  const [step, setStep] = useState('details')
  const [players, setPlayers] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const [name, setName] = useState(defaultTournamentName())
  const [gameType, setGameType] = useState(() => localStorage.getItem(LAST_TYPE_KEY) || 'singles')
  const [format, setFormat] = useState(() => {
    const saved = localStorage.getItem(LAST_FORMAT_KEY)
    return FORMAT_LABELS[saved] ? saved : 'round_robin_knockout'
  })
  const [advance, setAdvance] = useState(4)

  const [selected, setSelected] = useState([]) // player ids, in the order picked
  const [search, setSearch] = useState('')
  const [pairs, setPairs] = useState([]) // [[id, id], ...]
  const [picking, setPicking] = useState(null) // first player of a pair being made

  useEffect(() => {
    get('/players')
      .then((data) => setPlayers((data || []).sort((a, b) => a.name.localeCompare(b.name))))
      .catch((err) => setError(errorMessage(err)))
  }, [])

  // The most recent tournament (archived ones included), for "same as last time".
  // Looked up once when the players step opens. If it fails there is simply no button.
  const [lastTournament, setLastTournament] = useState(null)
  const [rosterBusy, setRosterBusy] = useState(false)
  const [rosterNote, setRosterNote] = useState('')
  const wantsLast = step === 'players'
  useEffect(() => {
    if (!wantsLast) return undefined
    let cancelled = false
    get('/tournaments', { include_archived: 'true' })
      .then((list) => {
        if (!cancelled && list && list.length > 0) setLastTournament({ id: list[0].id, name: list[0].name })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [wantsLast])

  const nameOf = useMemo(() => Object.fromEntries((players || []).map((p) => [p.id, p.name])), [players])
  const ratingOf = useMemo(() => Object.fromEntries((players || []).map((p) => [p.id, p.rating])), [players])
  const isDoubles = gameType === 'doubles'
  const teamCount = isDoubles ? Math.floor(selected.length / 2) : selected.length
  const paired = new Set(pairs.flat())
  const unpaired = selected.filter((id) => !paired.has(id))

  // --- players step ---

  const toggle = (id) => {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
    setPairs((ps) => ps.filter((p) => !p.includes(id)))
  }
  const visible = (players || []).filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
  const selectAll = () => setSelected((s) => [...s, ...visible.map((p) => p.id).filter((id) => !s.includes(id))])
  const clear = () => {
    setSelected([])
    setPairs([])
  }

  // Adds the last tournament's players to the selection. Players who are no
  // longer in /players (archived) are skipped. When both tournaments are doubles,
  // the old pairs come back too if both partners are active and still unpaired.
  const useLastRoster = async () => {
    setRosterBusy(true)
    setRosterNote('')
    try {
      const t = await get(`/tournaments/${lastTournament.id}`)
      const active = new Set((players || []).map((p) => p.id))
      const entrants = t.entrants || []
      const all = entrants.flatMap((e) => e.players || [])
      const keep = all.filter((p) => active.has(p.id))
      const skipped = all.length - keep.length
      setSelected((s) => [...s, ...keep.map((p) => p.id).filter((id) => !s.includes(id))])
      if (isDoubles && t.game_type === 'doubles') {
        setPairs((ps) => {
          const taken = new Set(ps.flat())
          const restored = []
          for (const e of entrants) {
            const ids = (e.players || []).map((p) => p.id)
            if (ids.length === 2 && ids.every((id) => active.has(id) && !taken.has(id))) {
              restored.push(ids)
              ids.forEach((id) => taken.add(id))
            }
          }
          return [...ps, ...restored]
        })
      }
      setRosterNote(
        skipped > 0
          ? `${skipped} ${skipped === 1 ? 'player' : 'players'} from ${t.name} ${skipped === 1 ? 'is' : 'are'} archived and ${skipped === 1 ? 'was' : 'were'} left out.`
          : '',
      )
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setRosterBusy(false)
    }
  }

  // --- teams step ---

  const tapPlayer = (id) => {
    if (picking === null) return setPicking(id)
    if (picking === id) return setPicking(null)
    setPairs((ps) => [...ps, [picking, id]])
    setPicking(null)
  }
  const unpair = (i) => setPairs((ps) => ps.filter((_, k) => k !== i))
  const suggestTeams = () => {
    const { pairs: made } = suggestBalancedTeams(unpaired.map((id) => ({ id, rating: ratingOf[id] ?? 0 })))
    setPairs((ps) => [...ps, ...made])
    setPicking(null)
  }
  const shuffleUnpaired = () => {
    const pool = [...unpaired]
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }
    const made = []
    for (let i = 0; i + 1 < pool.length; i += 2) made.push([pool[i], pool[i + 1]])
    setPairs((ps) => [...ps, ...made])
    setPicking(null)
  }

  // --- validation and create ---

  const minPlayers = isDoubles ? 4 : 2
  const playersProblem = selected.length < minPlayers ? `Pick at least ${minPlayers} players.` : ''
  const teams = isDoubles ? pairs : selected.map((id) => [id])
  const advanceProblem =
    format === 'round_robin_knockout' && (advance < 2 || advance > teams.length)
      ? `Between 2 and ${Math.max(2, teams.length)} teams can go through.`
      : ''
  const teamsProblem = isDoubles && unpaired.length > 0 ? 'Pair everyone before creating the tournament.' : ''

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const body = { name, game_type: gameType, format, teams }
      if (format === 'round_robin_knockout') body.advance_count = advance
      const t = await post('/tournaments', body)
      localStorage.setItem(LAST_FORMAT_KEY, format)
      localStorage.setItem(LAST_TYPE_KEY, gameType)
      navigate(`/tournaments/${t.id}`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      <Navigation />
      <main className="tournament">
        <header className="tournament-header">
          <h1>New tournament</h1>
          <p className="muted">
            Step {step === 'details' ? 1 : step === 'players' ? 2 : 3} of {isDoubles ? 3 : 2}
          </p>
        </header>
        <ErrorBanner message={error} onDismiss={() => setError('')} />

        {step === 'details' && (
          <form className="setup" onSubmit={(e) => { e.preventDefault(); if (name.trim()) setStep('players') }}>
            <div className="field">
              <label htmlFor="t-name">Name</label>
              <input id="t-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
            </div>

            <fieldset>
              <legend>Game type</legend>
              {[['singles', 'Singles'], ['doubles', 'Doubles (fixed teams)']].map(([v, label]) => (
                <label key={v} className="choice">
                  <input type="radio" name="game-type" checked={gameType === v} onChange={() => { setGameType(v); setPairs([]) }} />
                  {label}
                </label>
              ))}
            </fieldset>

            <fieldset>
              <legend>Format</legend>
              {Object.entries(FORMAT_LABELS).map(([v, label]) => (
                <label key={v} className="choice">
                  <input type="radio" name="format" checked={format === v} onChange={() => setFormat(v)} />
                  {label}
                </label>
              ))}
            </fieldset>

            {format === 'round_robin_knockout' && (
              <div className="field">
                <label htmlFor="t-advance">How many go through to the knockout</label>
                <input
                  id="t-advance"
                  type="number"
                  inputMode="numeric"
                  min="2"
                  value={advance}
                  onChange={(e) => setAdvance(Number(e.target.value))}
                />
              </div>
            )}

            <div className="sticky-footer">
              <button type="submit" className="btn btn-primary" disabled={!name.trim()}>Next: players</button>
            </div>
          </form>
        )}

        {step === 'players' && (
          <section className="setup" aria-labelledby="players-title">
            <h2 id="players-title">Who's playing?</h2>
            <div className="field">
              <label htmlFor="t-search">Find a player</label>
              <input id="t-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="row-actions">
              <button type="button" className="btn btn-secondary" onClick={selectAll}>Select all</button>
              <button type="button" className="btn btn-secondary" onClick={clear}>Clear</button>
            </div>
            {lastTournament && (
              <div className="row-actions">
                <button type="button" className="btn btn-secondary" disabled={players === null || rosterBusy} onClick={useLastRoster}>
                  {rosterBusy ? 'Loading...' : `Select last tournament's players (${lastTournament.name})`}
                </button>
              </div>
            )}
            {rosterNote && <p className="muted" role="status">{rosterNote}</p>}

            {players === null ? (
              <p className="muted">Loading players...</p>
            ) : (
              <ul className="checklist">
                {visible.map((p) => (
                  <li key={p.id}>
                    <label className="checklist-row">
                      <input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
                      <span>{p.name}</span>
                      <span className="muted">{p.rating}</span>
                    </label>
                  </li>
                ))}
                {visible.length === 0 && <li className="muted">No players match "{search}".</li>}
              </ul>
            )}

            <div className="sticky-footer">
              <span aria-live="polite">{selected.length} selected{isDoubles && selected.length > 0 ? ` · ${teamCount} teams` : ''}</span>
              <button type="button" className="btn btn-secondary" onClick={() => setStep('details')}>Back</button>
              {isDoubles ? (
                <button type="button" className="btn btn-primary" disabled={!!playersProblem} onClick={() => setStep('teams')}>
                  Next: teams
                </button>
              ) : (
                <button type="button" className="btn btn-primary" disabled={!!playersProblem || !!advanceProblem || busy} onClick={create}>
                  Create tournament
                </button>
              )}
            </div>
            {(playersProblem || (!isDoubles && advanceProblem)) && (
              <p className="muted">{playersProblem || advanceProblem}</p>
            )}
          </section>
        )}

        {step === 'teams' && (
          <section className="setup" aria-labelledby="teams-title">
            <h2 id="teams-title">Teams</h2>
            <p className="muted">Tap two players to pair them.</p>

            <ul className="pair-list">
              {pairs.map((p, i) => (
                <li key={p.join('-')}>
                  <span>
                    <span>Team {i + 1}: {nameOf[p[0]]} + {nameOf[p[1]]}</span>{' '}
                    <span className="muted team-average">avg {teamAverage(p, ratingOf)}</span>
                  </span>
                  <button type="button" className="btn btn-secondary" onClick={() => unpair(i)}>Unpair</button>
                </li>
              ))}
            </ul>

            {unpaired.length > 0 && (
              <>
                <h3>Unpaired</h3>
                <div className="chips">
                  {unpaired.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={`chip${picking === id ? ' chip-selected' : ''}`}
                      aria-pressed={picking === id}
                      onClick={() => tapPlayer(id)}
                    >
                      {nameOf[id]}
                    </button>
                  ))}
                </div>
                {unpaired.length > 1 && (
                  <div className="row-actions">
                    <button type="button" className="btn btn-secondary" onClick={suggestTeams}>Suggest balanced teams</button>
                    <button type="button" className="btn btn-secondary" onClick={shuffleUnpaired}>Shuffle unpaired</button>
                  </div>
                )}
              </>
            )}

            {unpaired.length === 1 && (
              <div className="notice" role="note">
                <p>{nameOf[unpaired[0]]} needs a partner or sits out.</p>
                <button type="button" className="btn btn-secondary" onClick={() => toggle(unpaired[0])}>
                  {nameOf[unpaired[0]]} sits out
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setStep('players')}>Add a player</button>
              </div>
            )}

            <div className="sticky-footer">
              <span>{pairs.length} teams</span>
              <button type="button" className="btn btn-secondary" onClick={() => setStep('players')}>Back</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!!teamsProblem || pairs.length < 2 || !!advanceProblem || busy}
                onClick={create}
              >
                Create tournament
              </button>
            </div>
            {(teamsProblem || advanceProblem) && <p className="muted">{teamsProblem || advanceProblem}</p>}
          </section>
        )}
      </main>
    </div>
  )
}

export default NewTournament
