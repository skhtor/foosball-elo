import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ConfirmDialog from './components/ConfirmDialog'
import ResultDialog from './components/ResultDialog'
import { get, put, del, errorMessage } from './api'

const PAGE_SIZE = 50

function GameHistory({ players, error, refreshKey, onError }) {
  const [games, setGames] = useState(null)
  const [editingGame, setEditingGame] = useState(null)
  const [confirmUndo, setConfirmUndo] = useState(null)
  const [undoing, setUndoing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [undoError, setUndoError] = useState('')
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

  const askUndo = (game) => {
    setEditingGame(null)
    setUndoError('')
    setConfirmUndo(game)
  }

  const undoGame = async () => {
    setUndoing(true)
    try {
      await del(`/games/${confirmUndo.id}`)
    } catch (err) {
      setUndoError(errorMessage(err))
      return
    } finally {
      setUndoing(false)
    }
    setConfirmUndo(null)
    fetchGames()
  }

  // Returns the error text (shown in the dialog) or nothing on success.
  const saveScores = async ({ score_a, score_b }) => {
    setSaving(true)
    try {
      await put(`/games/${editingGame.id}`, { team1_score: score_a, team2_score: score_b })
    } catch (err) {
      return errorMessage(err)
    } finally {
      setSaving(false)
    }
    setEditingGame(null)
    fetchGames()
    return undefined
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
                {!game.tournament_id && (
                  <span className="button-row">
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => setEditingGame(game)}>Edit</button>
                    <button type="button" className="btn btn-danger-quiet btn-small" onClick={() => askUndo(game)}>Undo</button>
                  </span>
                )}
              </div>

              <GameSides game={game} />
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
      {editingGame && (
        <ResultDialog
          title="Edit game"
          sides={[{ label: sideNames(editingGame, 1) }, { label: sideNames(editingGame, 2) }]}
          initial={editingGame.score_recorded ? [teamScore(editingGame, 1), teamScore(editingGame, 2)] : ['', '']}
          played
          busy={saving}
          onClose={() => setEditingGame(null)}
          onSave={saveScores}
          onUndo={() => askUndo(editingGame)}
        />
      )}
      {confirmUndo && (
        <ConfirmDialog
          title="Undo this game?"
          confirmLabel="Undo game"
          cancelLabel="Keep game"
          busy={undoing}
          onCancel={() => setConfirmUndo(null)}
          onConfirm={undoGame}
        >
          <p>Undo this game? Ratings are recalculated as if it never happened.</p>
          {undoError && <p role="alert" className="form-error">{undoError}</p>}
        </ConfirmDialog>
      )}
    </section>
  )
}

function team1Won(game) {
  return game.players.find(p => p.team === 1)?.score > game.players.find(p => p.team === 2)?.score
}

function teamScore(game, team) {
  return game.players.find(p => p.team === team)?.score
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
      {game.score_recorded ? (
        <span className="game-score">{teamScore(game, 1)}–{teamScore(game, 2)}</span>
      ) : (
        <span className="game-vs">vs</span>
      )}
      {side(2, !won1)}
    </div>
  )
}

export default GameHistory
