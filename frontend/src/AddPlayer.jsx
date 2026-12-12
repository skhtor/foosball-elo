import { useState, useEffect } from 'react'
import Navigation from './Navigation'
import ErrorBanner from './components/ErrorBanner'
import { get, post, put, errorMessage } from './api'
import './App.css'

function AddPlayer() {
  const [newPlayerName, setNewPlayerName] = useState('')
  const [players, setPlayers] = useState([])
  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    fetchPlayers()
  }, [])

  const fetchPlayers = async () => {
    try {
      const data = await get('/players', { include_archived: 'true' })
      setPlayers((data || []).sort((a, b) => a.name.localeCompare(b.name)))
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const createPlayer = async (e) => {
    e.preventDefault()
    if (!newPlayerName.trim()) return
    try {
      await post('/players', { name: newPlayerName })
      setNewPlayerName('')
      setError('')
      fetchPlayers()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const archivePlayer = async (id) => {
    if (!confirm('Archive this player? They will be hidden from the leaderboard and game entry, and their past games and ratings are kept.')) return
    try {
      await post(`/players/${id}/archive`)
      setError('')
      fetchPlayers()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const restorePlayer = async (id) => {
    try {
      await post(`/players/${id}/unarchive`)
      setError('')
      fetchPlayers()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const startEdit = (player) => {
    setEditingId(player.id)
    setEditName(player.name)
  }

  const cancelEdit = () => {
    setEditingId(null)
    setEditName('')
  }

  const saveEdit = async (id) => {
    if (!editName.trim()) return
    try {
      await put(`/players/${id}`, { name: editName })
      setEditingId(null)
      setEditName('')
      setError('')
      fetchPlayers()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const active = players.filter(p => !p.archived_at)
  const archived = players.filter(p => p.archived_at)

  return (
    <div className="app">
      <h1>⚽ Players</h1>
      <Navigation />
      <div className="container">
        <ErrorBanner message={error} onRetry={fetchPlayers} onDismiss={() => setError('')} />
        <div className="section">
          <h2>Add Player</h2>
          <form onSubmit={createPlayer}>
            <input
              type="text"
              value={newPlayerName}
              onChange={(e) => setNewPlayerName(e.target.value)}
              placeholder="Player name"
            />
            <button type="submit">Add Player</button>
          </form>
        </div>
        <div className="section">
          <h2>All Players</h2>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Rating</th>
                <th>W-L</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {active.map(p => (
                <tr key={p.id}>
                  <td>
                    {editingId === p.id ? (
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        autoFocus
                      />
                    ) : (
                      p.name
                    )}
                  </td>
                  <td>{Math.round(p.rating)}</td>
                  <td>{p.wins}-{p.losses}</td>
                  <td>
                    {editingId === p.id ? (
                      <>
                        <button onClick={() => saveEdit(p.id)}>Save</button>
                        <button onClick={cancelEdit}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button className="edit" onClick={() => startEdit(p)}>Edit</button>
                        <button className="delete" onClick={() => archivePlayer(p.id)}>Archive</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {archived.length > 0 && (
          <div className="section">
            <h2>Archived Players ({archived.length})</h2>
            <table>
              <tbody>
                {archived.map(p => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{Math.round(p.rating)}</td>
                    <td>{p.wins}-{p.losses}</td>
                    <td>
                      <button onClick={() => restorePlayer(p.id)}>Restore</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

export default AddPlayer
