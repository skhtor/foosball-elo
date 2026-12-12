import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Navigation from './Navigation'
import ErrorBanner from './components/ErrorBanner'
import { get, errorMessage } from './api'
import './App.css'

function Leaderboard() {
  const [leaderboard, setLeaderboard] = useState(null)
  const [error, setError] = useState('')

  const fetchLeaderboard = useCallback(async () => {
    try {
      const data = await get('/leaderboard')
      setLeaderboard(data || [])
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const load = () =>
      get('/leaderboard')
        .then((data) => {
          if (cancelled) return
          setLeaderboard(data || [])
          setError('')
        })
        .catch((err) => !cancelled && setError(errorMessage(err)))
    load()
    const interval = setInterval(load, 30000) // Refresh every 30s
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  return (
    <div className="app">
      <Navigation />
      <main className="page">
        <div className="page-header">
          <h1>Leaderboard</h1>
          {leaderboard && <p>{leaderboard.length} players</p>}
        </div>
        <ErrorBanner message={error} onRetry={fetchLeaderboard} />

        <section className="section" aria-label="Rankings">
          {leaderboard === null && !error && <p className="muted">Loading rankings...</p>}
          {leaderboard && leaderboard.length === 0 && (
            <p className="empty-state">No players yet. Add players, then record a game.</p>
          )}
          {leaderboard && leaderboard.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Player</th>
                    <th scope="col" className="num">Rating</th>
                    <th scope="col" className="num">W–L</th>
                    <th scope="col" className="num">Games</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((player, idx) => (
                    <tr key={player.id}>
                      <td className="rank">{idx + 1}</td>
                      <th scope="row"><Link to={`/player/${player.id}`}>{player.name}</Link></th>
                      <td className="num rating">{player.rating}</td>
                      <td className="num">{player.wins}–{player.losses}</td>
                      <td className="num">{player.games_played}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

export default Leaderboard
