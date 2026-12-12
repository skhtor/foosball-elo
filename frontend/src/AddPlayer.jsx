import { Fragment, useCallback, useEffect, useState } from 'react'
import Navigation from './Navigation'
import ErrorBanner from './components/ErrorBanner'
import { get, post, put, errorMessage } from './api'
import './App.css'

function AddPlayer() {
  const [newPlayerName, setNewPlayerName] = useState('')
  const [players, setPlayers] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName] = useState('')
  const [error, setError] = useState('')

  const fetchPlayers = useCallback(async () => {
    try {
      const data = await get('/players', { include_archived: 'true' })
      setPlayers((data || []).sort((a, b) => a.name.localeCompare(b.name)))
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    get('/players', { include_archived: 'true' })
      .then((data) => !cancelled && setPlayers((data || []).sort((a, b) => a.name.localeCompare(b.name))))
      .catch((err) => !cancelled && setError(errorMessage(err)))
    return () => {
      cancelled = true
    }
  }, [])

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

  const saveEdit = async (e, id) => {
    e.preventDefault()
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

  const active = (players || []).filter(p => !p.archived_at)
  const archived = (players || []).filter(p => p.archived_at)

  return (
    <div className="app">
      <Navigation />
      <main className="page">
        <div className="page-header">
          <h1>Players</h1>
          {players && <p>{active.length} active</p>}
        </div>
        <ErrorBanner message={error} onRetry={fetchPlayers} onDismiss={() => setError('')} />

        <section className="section" aria-labelledby="add-player-title">
          <h2 id="add-player-title">Add a player</h2>
          <form onSubmit={createPlayer} className="inline-form">
            <div className="field">
              <label htmlFor="new-player-name">Name</label>
              <input
                id="new-player-name"
                type="text"
                value={newPlayerName}
                onChange={(e) => setNewPlayerName(e.target.value)}
                maxLength={100}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={!newPlayerName.trim()}>Add player</button>
          </form>
        </section>

        <section className="section" aria-labelledby="active-title">
          <h2 id="active-title">Active players</h2>
          {players === null && !error && <p className="muted">Loading players...</p>}
          {players && active.length === 0 && <p className="empty-state">No players yet. Add the first one above.</p>}
          {active.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col" className="num">Rating</th>
                    <th scope="col" className="num">W–L</th>
                    <th scope="col"><span className="visually-hidden">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {active.map(p => (
                    <tr key={p.id}>
                      <th scope="row">
                        {editingId === p.id ? (
                          <form id={`rename-${p.id}`} onSubmit={(e) => saveEdit(e, p.id)}>
                            <label htmlFor={`rename-input-${p.id}`} className="visually-hidden">New name for {p.name}</label>
                            <input
                              id={`rename-input-${p.id}`}
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              maxLength={100}
                              autoFocus
                            />
                          </form>
                        ) : (
                          p.name
                        )}
                      </th>
                      <td className="num rating">{p.rating}</td>
                      <td className="num">{p.wins}–{p.losses}</td>
                      <td>
                        <div className="button-row button-row-end">
                          {/* Distinct keys make React create new buttons. Reusing the clicked
                              Rename button as the Save (submit) button made the same click
                              submit the form and close it straight away. */}
                          {editingId === p.id ? (
                            <Fragment key="editing">
                              <button type="submit" form={`rename-${p.id}`} className="btn btn-primary btn-small">Save</button>
                              <button type="button" className="btn btn-secondary btn-small" onClick={cancelEdit}>Cancel</button>
                            </Fragment>
                          ) : (
                            <Fragment key="viewing">
                              <button type="button" className="btn btn-secondary btn-small" onClick={() => startEdit(p)}>Rename</button>
                              <button type="button" className="btn btn-danger-quiet btn-small" onClick={() => archivePlayer(p.id)}>Archive</button>
                            </Fragment>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {archived.length > 0 && (
          <section className="section" aria-labelledby="archived-title">
            <h2 id="archived-title">Archived players ({archived.length})</h2>
            <p className="muted">Hidden from the leaderboard and game entry. Their games still count.</p>
            <div className="table-wrap">
              <table>
                <tbody>
                  {archived.map(p => (
                    <tr key={p.id}>
                      <th scope="row">{p.name}</th>
                      <td className="num rating">{p.rating}</td>
                      <td className="num">{p.wins}–{p.losses}</td>
                      <td>
                        <div className="button-row button-row-end">
                          <button type="button" className="btn btn-secondary btn-small" onClick={() => restorePlayer(p.id)}>Restore</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

export default AddPlayer
