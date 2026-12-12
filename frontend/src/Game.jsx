import { useState, useEffect } from 'react'
import Navigation from './Navigation'
import ErrorBanner from './components/ErrorBanner'
import { get, post, put, del, errorMessage } from './api'
import './App.css'

const PAGE_SIZE = 50

function Game() {
  const [players, setPlayers] = useState([])
  const [games, setGames] = useState([])
  const [gameType, setGameType] = useState('singles')
  const [team1Players, setTeam1Players] = useState([])
  const [team2Players, setTeam2Players] = useState([])
  const [winner, setWinner] = useState('team1')
  const [editingGame, setEditingGame] = useState(null)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filterPlayerId, setFilterPlayerId] = useState('')
  const [searchTerms, setSearchTerms] = useState({
    team1_0: '', team1_1: '', team2_0: '', team2_1: ''
  })
  const [showDropdowns, setShowDropdowns] = useState({
    team1_0: false, team1_1: false, team2_0: false, team2_1: false
  })

  useEffect(() => {
    fetchPlayers()
    fetchGames()

    const handleClickOutside = (event) => {
      // Don't close if clicking inside a dropdown
      if (event.target.closest('.player-dropdown')) return
      setShowDropdowns({ team1_0: false, team1_1: false, team2_0: false, team2_1: false })
    }
    document.addEventListener('click', handleClickOutside)
    return () => document.removeEventListener('click', handleClickOutside)
  }, [])

  const fetchPlayers = async () => {
    try {
      const data = await get('/players')
      setPlayers((data || []).sort((a, b) => a.name.localeCompare(b.name)))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  // Loads the newest page. Pass a player id to filter; defaults to the current filter.
  const fetchGames = async (playerId = filterPlayerId) => {
    try {
      const data = (await get('/games', { limit: PAGE_SIZE, player_id: playerId })) || []
      setGames(data)
      setHasMore(data.length === PAGE_SIZE)
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }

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

  const changeFilter = (playerId) => {
    setFilterPlayerId(playerId)
    fetchGames(playerId)
  }

  const filterPlayers = (searchTerm, excludeIds = []) => {
    if (!searchTerm) return players.filter(p => !excludeIds.includes(p.id))
    return players.filter(p =>
      !excludeIds.includes(p.id) &&
      p.name.toLowerCase().includes(searchTerm.toLowerCase())
    ).sort((a, b) => a.name.localeCompare(b.name))
  }

  const selectPlayer = (playerId, playerName, field) => {
    const [team, index] = field.split('_')
    if (team === 'team1') {
      const newPlayers = [...team1Players]
      newPlayers[parseInt(index)] = playerId
      setTeam1Players(newPlayers.filter(Boolean))
    } else {
      const newPlayers = [...team2Players]
      newPlayers[parseInt(index)] = playerId
      setTeam2Players(newPlayers.filter(Boolean))
    }
    setSearchTerms(prev => ({ ...prev, [field]: playerName }))
    setShowDropdowns(prev => ({ ...prev, [field]: false }))
  }

  const recordGame = async (e) => {
    e.preventDefault()
    if (team1Players.length === 0 || team2Players.length === 0) return

    try {
      await post('/games', {
        game_type: gameType,
        teams: [
          { player_ids: team1Players.map(Number), score: winner === 'team1' ? 10 : 0 },
          { player_ids: team2Players.map(Number), score: winner === 'team2' ? 10 : 0 }
        ]
      })
    } catch (err) {
      // Keep the form as it is so nothing has to be re-entered.
      setError(errorMessage(err))
      return
    }

    setTeam1Players([])
    setTeam2Players([])
    setWinner('team1')
    setSearchTerms({ team1_0: '', team1_1: '', team2_0: '', team2_1: '' })
    setShowDropdowns({ team1_0: false, team1_1: false, team2_0: false, team2_1: false })
    fetchGames()
  }

  const deleteGame = async (gameId) => {
    if (!confirm('Undo this game? This will revert all rating changes.')) return
    try {
      await del(`/games/${gameId}`)
    } catch (err) {
      setError(errorMessage(err))
      return
    }
    fetchGames()
  }

  const editGame = (game) => {
    setEditingGame(game)
  }

  const updateGame = async (gameId, newWinner) => {
    try {
      await put(`/games/${gameId}`, {
        team1_score: newWinner === 'team1' ? 10 : 0,
        team2_score: newWinner === 'team2' ? 10 : 0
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
      <h1>⚽ Record Game</h1>
      <Navigation />
      <div className="container">
        <ErrorBanner message={error} onDismiss={() => setError('')} />
        <div className="section">
          <h2>Record Game</h2>
          <form onSubmit={recordGame}>
            <div className="game-type">
              <label>
                <input type="radio" value="singles" checked={gameType === 'singles'} onChange={(e) => setGameType(e.target.value)} />
                Singles
              </label>
              <label>
                <input type="radio" value="doubles" checked={gameType === 'doubles'} onChange={(e) => setGameType(e.target.value)} />
                Doubles
              </label>
            </div>

            <div className="teams">
              <div className="team">
                <h3>Team 1</h3>
                <div style={{position: 'relative'}} className="player-dropdown">
                  <input
                    type="text"
                    placeholder="Search player..."
                    value={searchTerms.team1_0}
                    onChange={(e) => {
                      setSearchTerms(prev => ({ ...prev, team1_0: e.target.value }))
                      setShowDropdowns(prev => ({ ...prev, team1_0: true }))
                    }}
                    onFocus={() => setShowDropdowns(prev => ({ ...prev, team1_0: true }))}
                  />
                  {showDropdowns.team1_0 && (
                    <div style={{position: 'absolute', top: '100%', left: 0, right: 0, background: 'white', border: '1px solid #ccc', maxHeight: '200px', overflowY: 'auto', zIndex: 1000}}>
                      {filterPlayers(searchTerms.team1_0).map(p => (
                        <div key={p.id} onClick={() => selectPlayer(p.id, p.name, 'team1_0')} style={{padding: '8px', cursor: 'pointer', borderBottom: '1px solid #eee'}}>
                          {p.name}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {gameType === 'doubles' && (
                  <div style={{position: 'relative', marginTop: '10px'}} className="player-dropdown">
                    <input
                      type="text"
                      placeholder="Search partner..."
                      value={searchTerms.team1_1}
                      onChange={(e) => {
                        setSearchTerms(prev => ({ ...prev, team1_1: e.target.value }))
                        setShowDropdowns(prev => ({ ...prev, team1_1: true }))
                      }}
                      onFocus={() => setShowDropdowns(prev => ({ ...prev, team1_1: true }))}
                    />
                    {showDropdowns.team1_1 && (
                      <div style={{position: 'absolute', top: '100%', left: 0, right: 0, background: 'white', border: '1px solid #ccc', maxHeight: '200px', overflowY: 'auto', zIndex: 1000}}>
                        {filterPlayers(searchTerms.team1_1, [Number(team1Players[0])]).map(p => (
                          <div key={p.id} onClick={() => selectPlayer(p.id, p.name, 'team1_1')} style={{padding: '8px', cursor: 'pointer', borderBottom: '1px solid #eee'}}>
                            {p.name}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="team">
                <h3>Team 2</h3>
                <div style={{position: 'relative'}} className="player-dropdown">
                  <input
                    type="text"
                    placeholder="Search player..."
                    value={searchTerms.team2_0}
                    onChange={(e) => {
                      setSearchTerms(prev => ({ ...prev, team2_0: e.target.value }))
                      setShowDropdowns(prev => ({ ...prev, team2_0: true }))
                    }}
                    onFocus={() => setShowDropdowns(prev => ({ ...prev, team2_0: true }))}
                  />
                  {showDropdowns.team2_0 && (
                    <div style={{position: 'absolute', top: '100%', left: 0, right: 0, background: 'white', border: '1px solid #ccc', maxHeight: '200px', overflowY: 'auto', zIndex: 1000}}>
                      {filterPlayers(searchTerms.team2_0, team1Players.map(Number)).map(p => (
                        <div key={p.id} onClick={() => selectPlayer(p.id, p.name, 'team2_0')} style={{padding: '8px', cursor: 'pointer', borderBottom: '1px solid #eee'}}>
                          {p.name}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {gameType === 'doubles' && (
                  <div style={{position: 'relative', marginTop: '10px'}} className="player-dropdown">
                    <input
                      type="text"
                      placeholder="Search partner..."
                      value={searchTerms.team2_1}
                      onChange={(e) => {
                        setSearchTerms(prev => ({ ...prev, team2_1: e.target.value }))
                        setShowDropdowns(prev => ({ ...prev, team2_1: true }))
                      }}
                      onFocus={() => setShowDropdowns(prev => ({ ...prev, team2_1: true }))}
                    />
                    {showDropdowns.team2_1 && (
                      <div style={{position: 'absolute', top: '100%', left: 0, right: 0, background: 'white', border: '1px solid #ccc', maxHeight: '200px', overflowY: 'auto', zIndex: 1000}}>
                        {filterPlayers(searchTerms.team2_1, [...team1Players.map(Number), Number(team2Players[0])]).map(p => (
                          <div key={p.id} onClick={() => selectPlayer(p.id, p.name, 'team2_1')} style={{padding: '8px', cursor: 'pointer', borderBottom: '1px solid #eee'}}>
                            {p.name}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div style={{marginBottom: '15px'}}>
              <h3>Winner</h3>
              <div className="game-type">
                <label>
                  <input type="radio" value="team1" checked={winner === 'team1'} onChange={(e) => setWinner(e.target.value)} />
                  Team 1
                </label>
                <label>
                  <input type="radio" value="team2" checked={winner === 'team2'} onChange={(e) => setWinner(e.target.value)} />
                  Team 2
                </label>
              </div>
            </div>

            <button type="submit">Record Game</button>
          </form>
        </div>

        <div className="section">
          <h2>Recent Games</h2>
          <div style={{marginBottom: '12px'}}>
            <label htmlFor="game-filter" style={{marginRight: '8px'}}>Show games for</label>
            <select id="game-filter" value={filterPlayerId} onChange={(e) => changeFilter(e.target.value)}>
              <option value="">Everyone</option>
              {players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          {games.length === 0 && !error && <p>No games yet.</p>}
          {games.map(game => {
            const team1Won = game.players.find(p => p.team === 1)?.score > game.players.find(p => p.team === 2)?.score
            return (
              <div key={game.id} className="game">
                <div className="game-header">
                  {game.game_type}
                  <button
                    className="edit"
                    onClick={() => editGame(game)}
                    style={{marginLeft: '10px'}}
                  >
                    Edit
                  </button>
                  <button
                    className="delete"
                    onClick={() => deleteGame(game.id)}
                    style={{marginLeft: '10px'}}
                  >
                    Undo
                  </button>
                </div>
                {editingGame?.id === game.id ? (
                  <div style={{padding: '10px', background: '#f8f9fa', borderRadius: '4px'}}>
                    <div style={{marginBottom: '10px'}}>
                      <strong>Winner:</strong>
                      <label style={{marginLeft: '15px'}}>
                        <input
                          type="radio"
                          name={`winner-${game.id}`}
                          value="team1"
                          defaultChecked={team1Won}
                        /> Team 1
                      </label>
                      <label style={{marginLeft: '15px'}}>
                        <input
                          type="radio"
                          name={`winner-${game.id}`}
                          value="team2"
                          defaultChecked={!team1Won}
                        /> Team 2
                      </label>
                    </div>
                    <button
                      onClick={() => {
                        const newWinner = document.querySelector(`input[name="winner-${game.id}"]:checked`).value
                        updateGame(game.id, newWinner)
                      }}
                      style={{background: '#27ae60', marginRight: '10px'}}
                    >
                      Save
                    </button>
                    <button
                      onClick={() => setEditingGame(null)}
                      style={{background: '#95a5a6'}}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="game-teams">
                    <div className="game-team">
                      {game.players.filter(p => p.team === 1).map(p => (
                        <div key={p.player_id}>
                          {p.player_name}: {p.rating_before} → {p.rating_after} ({p.rating_after > p.rating_before ? '+' : ''}{p.rating_after - p.rating_before})
                        </div>
                      ))}
                      <div className="score">{team1Won ? 'W' : 'L'}</div>
                    </div>
                    <div className="vs">vs</div>
                    <div className="game-team">
                      {game.players.filter(p => p.team === 2).map(p => (
                        <div key={p.player_id}>
                          {p.player_name}: {p.rating_before} → {p.rating_after} ({p.rating_after > p.rating_before ? '+' : ''}{p.rating_after - p.rating_before})
                        </div>
                      ))}
                      <div className="score">{team1Won ? 'L' : 'W'}</div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {hasMore && (
            <button onClick={loadMore} disabled={loadingMore} style={{marginTop: '12px'}}>
              {loadingMore ? 'Loading...' : 'Load more'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default Game
