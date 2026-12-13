import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get, put, del, errorMessage } from './api'

const PAGE_SIZE = 50

function GameHistory({ players, error, refreshKey, onError }) {
  const [games, setGames] = useState(null)
  const [editingGame, setEditingGame] = useState(null)
  const [editWinner, setEditWinner] = useState('team1')
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filterPlayerId, setFilterPlayerId] = useState('')
  const setError = onError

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
  }, [filterPlayerId, setError])

  // Runs on load, when the filter changes, and when a game was recorded.
  useEffect(() => {
    fetchGames()
  }, [fetchGames, refreshKey])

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

export default GameHistory
