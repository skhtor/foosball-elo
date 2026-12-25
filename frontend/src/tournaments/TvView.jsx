import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { errorMessage, get } from '../api'
import { isRotating, matchById, namesById, playerNamesById, stageLine, teamName } from './format'
import Bracket from './Bracket'
import PlayerStandingsTable from './PlayerStandingsTable'
import Podium from './Podium'
import StandingsTable from './StandingsTable'
import useLiveTournament from './useLiveTournament'
import { SPLIT_ABOVE, boardLines, halves, pickTournament } from './tv'
import '../tournaments.css'
import '../tv.css'

const LIST_POLL_MS = 30000
const RETRY_MS = 10000

// Read-only wall display. /tv follows the newest running tournament,
// /tv/:tournamentId stays on one. No links, buttons or forms: it is only shown.
function TvView() {
  const { tournamentId } = useParams()
  useWakeLock()
  return <div className="tv">{tournamentId ? <TvTournament key={tournamentId} id={tournamentId} /> : <TvAuto />}</div>
}

// Asks the browser to keep the screen on. Silent when unsupported or refused.
function useWakeLock() {
  useEffect(() => {
    let lock = null
    let dead = false
    const acquire = async () => {
      try {
        if (dead || !navigator.wakeLock || (lock && !lock.released)) return
        const next = await navigator.wakeLock.request('screen')
        if (dead) {
          Promise.resolve(next.release?.()).catch(() => {})
          return
        }
        lock = next
      } catch {
        // not allowed right now; try again on the next visibility change
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') acquire()
    }
    acquire()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      dead = true
      document.removeEventListener('visibilitychange', onVisible)
      Promise.resolve(lock?.release?.()).catch(() => {})
    }
  }, [])
}

// Picks a tournament from the list and re-checks it every 30 seconds.
function TvAuto() {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const loaded = list !== null

  useEffect(() => {
    let cancelled = false
    const load = () =>
      get('/tournaments')
        .then((data) => {
          if (cancelled) return
          setList(data || [])
          setError('')
        })
        .catch((err) => {
          if (!cancelled) setError(errorMessage(err))
        })
    load()
    const timer = setInterval(load, loaded ? LIST_POLL_MS : RETRY_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [loaded])

  if (list === null) return <TvMessage text={error || 'Loading tournament'} muted={!error} />
  const picked = pickTournament(list)
  if (!picked) return <TvMessage text="No tournament yet." />
  return <TvTournament key={picked.id} id={String(picked.id)} />
}

function TvMessage({ text, muted = false }) {
  return (
    <main className="tv-message">
      <p className={muted ? 'muted' : undefined} role="status">{text}</p>
    </main>
  )
}

function TvTournament({ id }) {
  const { t, error, reconnecting } = useLiveTournament(id)

  useEffect(() => {
    if (!t) return undefined
    const before = document.title
    document.title = `${t.name} live`
    return () => {
      document.title = before
    }
  }, [t?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!t) return <TvMessage text={error || 'Loading tournament'} muted={!error} />

  const knockout = t.stage === 'knockout'
  const board = <Board t={t} knockout={knockout} />

  return (
    <>
      <header className="tv-top">
        <h1 className="tv-title">{t.name}</h1>
        <p className="tv-stage">{stageLine(t)}</p>
        {!t.finished &&
          (reconnecting ? (
            <p className="tv-status muted" role="status">Reconnecting</p>
          ) : (
            <p className="tv-status status-live" role="status">
              <span className="live-dot" aria-hidden="true" />
              <span>Live</span>
            </p>
          ))}
      </header>
      {t.finished ? (
        <main className="tv-main tv-main-finished">
          <Podium tournament={t} />
          {board}
        </main>
      ) : (
        <main className="tv-main">
          <UpNext t={t} />
          {board}
        </main>
      )}
    </>
  )
}

function Board({ t, knockout }) {
  const heading = knockout ? 'Bracket' : t.finished ? 'Final standings' : 'Leaderboard'
  return (
    <section className="tv-board" aria-labelledby="tv-board-title" style={{ '--tv-lines': boardLines(isRotating(t) ? t.player_standings : t.standings) }}>
      <h2 id="tv-board-title" className="tv-heading">{heading}</h2>
      {knockout ? <Bracket tournament={t} flat /> : isRotating(t) ? <SplitPlayers t={t} /> : <SplitTeams t={t} />}
    </section>
  )
}

// Long tables go into two columns (stacked on narrow screens). A table nobody
// has played in yet is a plain list, drawn once.
function SplitTeams({ t }) {
  const rows = t.standings || []
  if (rows.length <= SPLIT_ABOVE || rows.every((r) => r.played === 0)) return <StandingsTable tournament={t} />
  const [first, second] = halves(rows)
  const cut = t.format === 'round_robin_knockout' ? t.advance_count : null
  return (
    <div className="tv-split">
      <StandingsTable alwaysTable tournament={{ ...t, standings: first }} />
      <StandingsTable alwaysTable tournament={{ ...t, standings: second, advance_count: cut && cut > first.length ? cut - first.length : null }} />
    </div>
  )
}

function SplitPlayers({ t }) {
  const rows = t.player_standings || []
  const settled = t.stage === 'knockout'
  if (rows.length <= SPLIT_ABOVE || rows.every((r) => r.played === 0)) return <PlayerStandingsTable tournament={t} settled={settled} />
  const [first, second] = halves(rows)
  const cut = t.advance_count || null
  // The cut line is drawn by whichever column holds the last qualifier; the
  // first column keeps the full count for its "Top N" note.
  const next = cut && cut > first.length ? cut - first.length : null
  return (
    <div className="tv-split">
      <PlayerStandingsTable alwaysTable tournament={{ ...t, player_standings: first, advance_count: cut }} settled={settled} />
      <PlayerStandingsTable alwaysTable tournament={{ ...t, player_standings: second, advance_count: next }} settled={settled} />
    </div>
  )
}

function UpNext({ t }) {
  return (
    <section className="tv-next" aria-labelledby="tv-next-title">
      <h2 id="tv-next-title" className="tv-heading">Up next</h2>
      {isRotating(t) && t.stage === 'rotating' ? <Tables t={t} /> : <NextMatches t={t} />}
    </section>
  )
}

function NextMatches({ t }) {
  const names = namesById(t)
  const ready = (t.next_match_ids || []).map((id) => matchById(t, id)).filter(Boolean)
  if (ready.length === 0) return <p className="muted tv-wait">Waiting for the next match.</p>
  const [current, ...rest] = ready
  const then = rest.slice(0, 2)
  return (
    <>
      <p className="tv-label">{current.label}</p>
      <p className="tv-teams">
        <span>{names[current.entrant_a]}</span>
        <span className="tv-vs">vs</span>
        <span>{names[current.entrant_b]}</span>
      </p>
      {then.length > 0 && (
        <div className="tv-then">
          <h3 className="tv-then-title">Then:</h3>
          <ul>
            {then.map((m) => (
              <li key={m.id}>
                <span className="tv-then-label">{m.label}</span>
                <span>{names[m.entrant_a]} vs {names[m.entrant_b]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

function Tables({ t }) {
  const round = t.current_round
  const games = (t.rotating_matches || []).filter((m) => m.round === round)
  const names = playerNamesById(t)
  const sitting = (t.rotating_sits_out || []).find((s) => s.round === round)
  if (games.length === 0) return <p className="muted tv-wait">Waiting for the next round.</p>
  return (
    <>
      <p className="tv-label">Round {round} of {t.rounds}</p>
      <ul className="tv-tables" style={{ '--tv-tables': games.length }}>
        {games.map((m) => (
          <li key={m.id} className="tv-table">
            <span className="tv-table-no">Table {m.court + 1}:</span>
            <span className="tv-table-teams">{teamName(m.team_a)} vs {teamName(m.team_b)}</span>
            {m.game_id && <span className="tv-table-played">{m.score_a}–{m.score_b} Played</span>}
          </li>
        ))}
      </ul>
      {sitting && sitting.player_ids.length > 0 && (
        <p className="tv-sits">
          {sitting.player_ids.map((id) => names[id]).join(', ')} {sitting.player_ids.length === 1 ? 'sits' : 'sit'} out this round.
        </p>
      )}
    </>
  )
}

export default TvView
