import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import Navigation from './Navigation'
import ErrorBanner from './components/ErrorBanner'
import { get, errorMessage } from './api'
import './App.css'

function Leaderboard() {
  const [leaderboard, setLeaderboard] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    fetchLeaderboard()
    const interval = setInterval(fetchLeaderboard, 30000) // Refresh every 30s
    return () => clearInterval(interval)
  }, [])

  const fetchLeaderboard = async () => {
    try {
      const data = await get('/leaderboard')
      setLeaderboard(data || [])
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="app">
      <h1>⚽ Foosball Leaderboard</h1>
      <Navigation />
      <div className="container">
        <ErrorBanner message={error} onRetry={fetchLeaderboard} />
        <div className="section">
          <table>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Player</th>
                <th>Rating</th>
                <th>W-L</th>
                <th>Games</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((player, idx) => (
                <tr key={player.id}>
                  <td>{idx + 1}</td>
                  <td><Link to={`/player/${player.id}`} style={{color: '#3498db', textDecoration: 'none'}}>{player.name}</Link></td>
                  <td><strong>{player.rating}</strong></td>
                  <td>{player.wins}-{player.losses}</td>
                  <td>{player.games_played}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export default Leaderboard
