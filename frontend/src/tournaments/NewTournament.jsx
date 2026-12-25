import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Navigation from '../Navigation'
import ErrorBanner from '../components/ErrorBanner'
import { errorMessage, get, post } from '../api'
import { FINAL_SIZES, FORMAT_LABELS, defaultTournamentName } from './format'
import { MAX_ROUNDS, gamesNote, sitOutNote, suggestedRounds } from './rounds'
import { defaultOrder, mergeOrder, movedTag, moveSeed, roundOneNote, sameOrder } from './seeding'
import { suggestBalancedTeams, teamAverage } from './teams'
import '../tournaments.css'

const LAST_FORMAT_KEY = 'foosball_last_tournament_format'
const LAST_TYPE_KEY = 'foosball_last_tournament_type'

// Setup in steps:  details -> players -> (doubles) teams -> create
// Rotating partners has no teams step: partners change every round, so the
// players step also sets the rounds and the optional final.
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
  const [rounds, setRounds] = useState(null) // null: follow the suggestion for the player count
  const [finalSize, setFinalSize] = useState(0) // 0: no final
  const [thirdPlace, setThirdPlace] = useState(false)

  const [selected, setSelected] = useState([]) // player ids, in the order picked
  const [search, setSearch] = useState('')
  const [seedOrder, setSeedOrder] = useState([]) // manual seed order; [] until the organiser moves someone
  const [seedNote, setSeedNote] = useState('') // live announcement for the seeding list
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
  const rotating = format === 'rotating_partners'
  // Fixed doubles teams are picked in a teams step; rotating partners has none.
  const isDoubles = gameType === 'doubles' && !rotating
  const teamCount = isDoubles ? Math.floor(selected.length / 2) : selected.length
  const roundsValue = rounds ?? String(suggestedRounds(selected.length))
  const paired = new Set(pairs.flat())
  const unpaired = selected.filter((id) => !paired.has(id))

  // Seed order for rotating partners: the manual order kept so far, with new
  // players appended in rating order (see mergeOrder).
  const ratingOrder = useMemo(() => defaultOrder(selected, ratingOf), [selected, ratingOf])
  const order = useMemo(() => mergeOrder(seedOrder, selected, ratingOf), [seedOrder, selected, ratingOf])
  const manualSeeding = !sameOrder(order, ratingOrder)
  // Once the organiser has ordered anyone, later additions are fixed in place
  // too, so they don't shift around when the selection changes again.
  useEffect(() => {
    if (seedOrder.length > 0 && !sameOrder(seedOrder, order)) setSeedOrder(order)
  }, [seedOrder, order])

  // --- players step ---

  const toggle = (id) => {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
    setPairs((ps) => ps.filter((p) => !p.includes(id)))
    setSeedOrder((o) => o.filter((x) => x !== id))
    setSeedNote('')
  }
  const visible = (players || []).filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
  const selectAll = () => setSelected((s) => [...s, ...visible.map((p) => p.id).filter((id) => !s.includes(id))])
  const clear = () => {
    setSelected([])
    setPairs([])
    setSeedOrder([])
    setSeedNote('')
  }
  const moveSeedBy = (id, delta) => {
    const next = moveSeed(order, id, delta)
    setSeedOrder(next)
    setSeedNote(`${nameOf[id]} is now seed ${next.indexOf(id) + 1}`)
  }
  const resetSeeds = () => {
    setSeedOrder([])
    setSeedNote('Seeding reset to rating order')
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
      // Rotating partners events list everyone in players; a final adds entrants
      // made of the same players.
      const byId = new Map([...entrants.flatMap((e) => e.players || []), ...(t.players || [])].map((p) => [p.id, p]))
      const all = [...byId.values()]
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

  const minPlayers = isDoubles || rotating ? 4 : 2
  const playersProblem = selected.length < minPlayers ? `Pick at least ${minPlayers} players.` : ''
  const teams = isDoubles ? pairs : selected.map((id) => [id])
  const advanceProblem =
    format === 'round_robin_knockout' && (advance < 2 || advance > teams.length)
      ? `Between 2 and ${Math.max(2, teams.length)} teams can go through.`
      : ''
  const teamsProblem = isDoubles && unpaired.length > 0 ? 'Pair everyone before creating the tournament.' : ''
  // Teams in the knockout, for the match for 3rd place (needs semifinals: 4+).
  const knockoutTeams =
    format === 'knockout' ? teams.length : format === 'round_robin_knockout' ? advance : rotating ? finalSize / 2 : 0
  const offersThirdPlace = format === 'knockout' || format === 'round_robin_knockout' || (rotating && finalSize >= 8)
  const wantsThirdPlace = thirdPlace && offersThirdPlace
  const thirdPlaceProblem =
    wantsThirdPlace && knockoutTeams < 4 ? 'A match for 3rd place needs at least 4 teams in the knockout.' : ''
  const knockoutProblem = advanceProblem || thirdPlaceProblem
  const roundsNumber = Number(roundsValue)
  const rotatingProblem = !rotating
    ? ''
    : !Number.isInteger(roundsNumber) || roundsNumber < 1 || roundsNumber > MAX_ROUNDS
      ? `Choose between 1 and ${MAX_ROUNDS} rounds.`
      : finalSize > selected.length
        ? `A final for the top ${finalSize} needs at least ${finalSize} players.`
        : ''

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const body = rotating
        ? { name, game_type: 'doubles', format, players: order, rounds: roundsNumber }
        : { name, game_type: gameType, format, teams }
      if (rotating && manualSeeding) body.seeding = 'manual'
      if (format === 'round_robin_knockout') body.advance_count = advance
      if (rotating && finalSize) body.advance_count = finalSize
      if (wantsThirdPlace) body.third_place = true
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

            {!rotating && (
            <fieldset>
              <legend>Game type</legend>
              {[['singles', 'Singles'], ['doubles', 'Doubles (fixed teams)']].map(([v, label]) => (
                <label key={v} className="choice">
                  <input type="radio" name="game-type" checked={gameType === v} onChange={() => { setGameType(v); setPairs([]) }} />
                  {label}
                </label>
              ))}
            </fieldset>
            )}

            <fieldset>
              <legend>Format</legend>
              {Object.entries(FORMAT_LABELS).map(([v, label]) => (
                <label key={v} className="choice">
                  <input type="radio" name="format" checked={format === v} onChange={() => setFormat(v)} />
                  {label}
                </label>
              ))}
            </fieldset>

            {rotating && (
              <p className="muted">Doubles, with a new partner every round. Everyone is ranked on their own.</p>
            )}

            {(format === 'knockout' || format === 'round_robin_knockout') && (
              <label className="choice">
                <input type="checkbox" checked={thirdPlace} onChange={(e) => setThirdPlace(e.target.checked)} />
                Play a match for 3rd place (the semifinal losers)
              </label>
            )}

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

            {rotating && (
              <div className="rotating-setup">
                <div className="field">
                  <label htmlFor="t-rounds">Rounds</label>
                  <input
                    id="t-rounds"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="15"
                    value={roundsValue}
                    onChange={(e) => setRounds(e.target.value)}
                  />
                  {rounds !== null && String(suggestedRounds(selected.length)) !== roundsValue && selected.length >= 4 && (
                    <button type="button" className="btn btn-secondary" onClick={() => setRounds(null)}>
                      Use suggested ({suggestedRounds(selected.length)})
                    </button>
                  )}
                  {sitOutNote(selected.length, roundsNumber) && (
                    <p className="muted" aria-live="polite">{sitOutNote(selected.length, roundsNumber)}</p>
                  )}
                  {gamesNote(selected.length, roundsNumber, finalSize) && (
                    <p aria-live="polite">{gamesNote(selected.length, roundsNumber, finalSize)}</p>
                  )}
                  <p className="muted">You can add rounds or end early once it's running.</p>
                </div>
                {selected.length >= 4 && (
                  <section className="seeding" aria-labelledby="seeding-title">
                    <h3 id="seeding-title">Seeding</h3>
                    <p className="muted">Highest rating first. Move players to change the starting order.</p>
                    <ol className="seed-list">
                      {order.map((id, i) => {
                        const tag = movedTag(order, selected, ratingOf, id)
                        return (
                          <li key={id} className="seed-row">
                            <span className="seed-number">{i + 1}</span>
                            <span className="seed-name">{nameOf[id]}</span>
                            <span className="muted">{ratingOf[id]}</span>
                            {tag && <span className="tag">{tag}</span>}
                            <span className="seed-moves">
                              <button
                                type="button"
                                className="btn btn-secondary"
                                aria-label={`Move ${nameOf[id]} up`}
                                disabled={i === 0}
                                onClick={() => moveSeedBy(id, -1)}
                              >
                                Move up
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                aria-label={`Move ${nameOf[id]} down`}
                                disabled={i === order.length - 1}
                                onClick={() => moveSeedBy(id, 1)}
                              >
                                Move down
                              </button>
                            </span>
                          </li>
                        )
                      })}
                    </ol>
                    <p className="muted">{roundOneNote(order.length)}</p>
                    <p className="muted" role="status" aria-live="polite">{seedNote}</p>
                    <div className="row-actions">
                      <button type="button" className="btn btn-secondary" disabled={!manualSeeding} onClick={resetSeeds}>
                        Reset to rating order
                      </button>
                    </div>
                  </section>
                )}
                <fieldset>
                  <legend>Final</legend>
                  {[0, ...FINAL_SIZES].map((n) => (
                    <label key={n} className="choice">
                      <input
                        type="radio"
                        name="final"
                        checked={finalSize === n}
                        disabled={n > 0 && n > Math.max(selected.length, 4)}
                        onChange={() => setFinalSize(n)}
                      />
                      {n === 0 ? 'No final: the table decides' : `Knockout final for the top ${n}`}
                    </label>
                  ))}
                  <p className="muted">Final teams are 1st + 4th and 2nd + 3rd in each group of four.</p>
                  {finalSize >= 8 && (
                    <label className="choice">
                      <input type="checkbox" checked={thirdPlace} onChange={(e) => setThirdPlace(e.target.checked)} />
                      Play a match for 3rd place (the semifinal losers)
                    </label>
                  )}
                </fieldset>
              </div>
            )}

            <div className="sticky-footer">
              <span aria-live="polite">
                {selected.length} selected
                {isDoubles && selected.length > 0 ? ` · ${teamCount} teams` : ''}
                {rotating && selected.length >= 4 ? ` · ${tablesText(selected.length)}` : ''}
              </span>
              <button type="button" className="btn btn-secondary" onClick={() => setStep('details')}>Back</button>
              {isDoubles ? (
                <button type="button" className="btn btn-primary" disabled={!!playersProblem} onClick={() => setStep('teams')}>
                  Next: teams
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!!playersProblem || !!knockoutProblem || !!rotatingProblem || busy}
                  onClick={create}
                >
                  Create tournament
                </button>
              )}
            </div>
            {(playersProblem || (!isDoubles && (knockoutProblem || rotatingProblem))) && (
              <p className="muted">{playersProblem || knockoutProblem || rotatingProblem}</p>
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
                disabled={!!teamsProblem || pairs.length < 2 || !!knockoutProblem || busy}
                onClick={create}
              >
                Create tournament
              </button>
            </div>
            {(teamsProblem || knockoutProblem) && <p className="muted">{teamsProblem || knockoutProblem}</p>}
          </section>
        )}
      </main>
    </div>
  )
}

// "2 tables a round, 1 sits out"
function tablesText(n) {
  const tables = Math.floor(n / 4)
  const out = n % 4
  return `${tables} table${tables === 1 ? '' : 's'} a round${out ? `, ${out} sit${out === 1 ? 's' : ''} out` : ''}`
}

export default NewTournament
