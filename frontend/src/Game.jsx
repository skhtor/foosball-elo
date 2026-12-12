import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Navigation from './Navigation'
import ErrorBanner from './components/ErrorBanner'
import PlayerPicker from './components/PlayerPicker'
import { get, post, put, del, errorMessage } from './api'
import './App.css'

const PAGE_SIZE = 50
const EMPTY_TEAMS = { team1: [null, null], team2: [null, null] }

function Game() {
  const [players, setPlayers] = useState([])
  const [games, setGames] = useState(null)
  const [gameType, setGameType] = useState('singles')
  const [teams, setTeams] = useState(EMPTY_TEAMS)
  const [winner, setWinner] = useState('team1')
  const [editingGame, setEditingGame] = useState(null)
  const [editWinner, setEditWinner] = useState('team1')
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filterPlayerId, setFilterPlayerId] = useState('')
  const [saving, setSaving] = useState(false)

  const fetchPlayers = useCallback(async () => {
    try {
      const data = await get('/players')
      setPlayers((data || []).sort((a, b) => a.name.localeCompare(b.name)))
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  // Loads the newest page for the current filter.
  const fetchGames = useCallback(async () => {
    try {
      const data = (await get('/games', { limit: PAGE_SIZE, player_id: filterPlayerId })) || []
      setGames(data)
      setHasMore(data.length === PAGE_SIZE)
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [filterPlayerId])

  useEffect(() => {
    fetchPlayers()
  }, [fetchPlayers])

  // Runs on load and again whenever the filter changes.
  useEffect(() => {
    fetchGames()
  }, [fetchGames])

  // Loads the next page, starting after the last game shown.
  const loadMore = async () => {
    const last = games[games.length - 1]
    if (!last) return
    setLoadingMore(true)
    try {
      const data = (await get('/games', {
        limit: PAGE_SIZE,
        before: last.played_at,
        before_id: last.id,
        player_id: filterPlayerId,
      })) || []
      setGames(prev => [...prev, ...data])
      setHasMore(data.length === PAGE_SIZE)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoadingMore(false)
    }
  }

  const changeFilter = (playerId) => setFilterPlayerId(playerId)

  const perTeam = gameType === 'doubles' ? 2 : 1
  const chosen = (team) => teams[team].slice(0, perTeam).filter(Boolean)
  const allChosen = [...chosen('team1'), ...chosen('team2')]
  const ready = chosen('team1').length === perTeam && chosen('team2').length === perTeam
  const nameOf = (id) => players.find(p => p.id === id)?.name
  const teamLabel = (team) => chosen(team).map(nameOf).join(' + ') || (team === 'team1' ? 'Team 1' : 'Team 2')

  const setPlayer = (team, slot, id) => {
    setTeams(t => ({ ...t, [team]: t[team].map((v, i) => (i === slot ? id : v)) }))
  }

  const recordGame = async (e) => {
    e.preventDefault()
    if (!ready) return
    setSaving(true)
    try {
      await post('/games', {
        game_type: gameType,
        teams: [
          { player_ids: chosen('team1'), score: winner === 'team1' ? 10 : 0 },
          { player_ids: chosen('team2'), score: winner === 'team2' ? 10 : 0 },
        ],
      })
    } catch (err) {
      // Keep the form as it is so nothing has to be re-entered.
      setError(errorMessage(err))
      return
    } finally {
      setSaving(false)
    }

    setTeams(EMPTY_TEAMS)
    setWinner('team1')
    setError('')
    fetchGames()
  }

  const deleteGame = async (gameId) => {
    if (!confirm('Undo this game? Ratings are recalculated as if it never happened.')) return
    try {
      await del(`/games/${gameId}`)
    } catch (err) {
      setError(errorMessage(err))
      return
    }
    fetchGames()
  }

  const startEdit = (game) => {
    setEditingGame(game.id)
    setEditWinner(team1Won(game) ? 'team1' : 'team2')
  }

  const updateGame = async (gameId) => {
    try {
      await put(`/games/${gameId}`, {
        team1_score: editWinner === 'team1' ? 10 : 0,
        team2_score: editWinner === 'team2' ? 10 : 0,
      })
    } catch (err) {
      setError(errorMessage(err))
      return
    }
    setEditingGame(null)
    fetchGames()
  }

  return (
    <div className="app">
      <Navigation />
      <main className="page">
        <div className="page-header">
          <h1>Games</h1>
        </div>
        <ErrorBanner message={error} onDismiss={() => setError('')} />

        <section className="section" aria-labelledby="record-title">
          <h2 id="record-title">Record a game</h2>
          <form onSubmit={recordGame} className="page">
            <fieldset>
              <legend>Game type</legend>
              <div className="choices-inline">
                {[['singles', 'Singles'], ['doubles', 'Doubles']].map(([value, label]) => (
                  <label key={value} className="choice">
                    <input type="radio" name="game-type" value={value} checked={gameType === value} onChange={() => setGameType(value)} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="team-pickers">
              {['team1', 'team2'].map((team, t) => (
                <fieldset key={team}>
                  <legend>Team {t + 1}</legend>
                  {Array.from({ length: perTeam }, (_, slot) => (
                    <PlayerPicker
                      key={`${team}-${slot}-${gameType}`}
                      label={slot === 0 ? 'Player' : 'Partner'}
                      context={`Team ${t + 1}`}
                      players={players}
                      value={teams[team][slot]}
                      exclude={allChosen.filter(id => id !== teams[team][slot])}
                      onChange={(id) => setPlayer(team, slot, id)}
                    />
                  ))}
                </fieldset>
              ))}
            </div>

            <fieldset>
              <legend>Winner</legend>
              <div className="choices-inline">
                {['team1', 'team2'].map(team => (
                  <label key={team} className="choice">
                    <input type="radio" name="winner" value={team} checked={winner === team} onChange={() => setWinner(team)} />
                    {teamLabel(team)}
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <button type="submit" className="btn btn-primary" disabled={!ready || saving}>
                {saving ? 'Saving...' : 'Record game'}
              </button>
            </div>
          </form>
        </section>

        <section className="section" aria-labelledby="history-title">
          <div className="page-header">
            <h2 id="history-title">Recent games</h2>
            <div className="field filter-field">
              <label htmlFor="game-filter">Show games for</label>
              <select id="game-filter" value={filterPlayerId} onChange={(e) => changeFilter(e.target.value)}>
                <option value="">Everyone</option>
                {players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          </div>

          {games === null && !error && <p className="muted">Loading games...</p>}
          {games && games.length === 0 && <p className="empty-state">No games yet. Record the first one above.</p>}

          {games && games.length > 0 && (
            <ul className="game-list">
              {games.map(game => (
                <li key={game.id} className="game-row">
                  <div className="game-meta">
                    <span>{game.game_type === 'doubles' ? 'Doubles' : 'Singles'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(game.played_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                    {game.tournament_id && (
                      <Link to={`/tournaments/${game.tournament_id}`} className="tag">Tournament</Link>
                    )}
                    {!game.tournament_id && editingGame !== game.id && (
                      <span className="button-row">
                        <button type="button" className="btn btn-secondary btn-small" onClick={() => startEdit(game)}>Edit</button>
                        <button type="button" className="btn btn-danger-quiet btn-small" onClick={() => deleteGame(game.id)}>Undo</button>
                      </span>
                    )}
                  </div>

                  {editingGame === game.id ? (
                    <form className="notice" onSubmit={(e) => { e.preventDefault(); updateGame(game.id) }}>
                      <fieldset>
                        <legend>Winner</legend>
                        <div className="choices-inline">
                          {[1, 2].map(team => (
                            <label key={team} className="choice">
                              <input
                                type="radio"
                                name={`winner-${game.id}`}
                                checked={editWinner === `team${team}`}
                                onChange={() => setEditWinner(`team${team}`)}
                              />
                              {sideNames(game, team)}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <div className="button-row">
                        <button type="submit" className="btn btn-primary btn-small">Save</button>
                        <button type="button" className="btn btn-secondary btn-small" onClick={() => setEditingGame(null)}>Cancel</button>
                      </div>
                    </form>
                  ) : (
                    <GameSides game={game} />
                  )}
                </li>
              ))}
            </ul>
          )}

          {hasMore && (
            <div>
              <button type="button" className="btn btn-secondary" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'Loading...' : 'Load more'}
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

function team1Won(game) {
  return game.players.find(p => p.team === 1)?.score > game.players.find(p => p.team === 2)?.score
}

function sideNames(game, team) {
  return game.players.filter(p => p.team === team).map(p => p.player_name).join(' + ')
}

// Both teams of a game with each player's rating change; the winners are bold and marked.
function GameSides({ game }) {
  const won1 = team1Won(game)
  const side = (team, won) => (
    <div className={`game-side${team === 2 ? ' game-side-right' : ''}${won ? ' game-side-won' : ''}`}>
      {game.players.filter(p => p.team === team).map(p => {
        const delta = p.rating_after - p.rating_before
        return (
          <span key={p.player_id} className="game-player">
            <span className="game-player-name">{p.player_name}</span>
            <span className={`delta ${delta >= 0 ? 'delta-up' : 'delta-down'}`}>
              {delta >= 0 ? '+' : '−'}{Math.abs(delta)}
            </span>
          </span>
        )
      })}
      {won && <span className="win">✓ Won</span>}
    </div>
  )
  return (
    <div className="game-sides">
      {side(1, won1)}
      <span className="game-vs">vs</span>
      {side(2, !won1)}
    </div>
  )
}

export default Game
