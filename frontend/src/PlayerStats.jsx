import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import Navigation from './Navigation'
import ErrorBanner from './components/ErrorBanner'
import { get, errorMessage } from './api'
import './App.css'

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend
)


function PlayerStats() {
  const { playerId } = useParams()
  const [player, setPlayer] = useState(null)
  const [stats, setStats] = useState(null)
  const [headToHead, setHeadToHead] = useState([])
  const [ratingHistory, setRatingHistory] = useState([])
  const [recentGames, setRecentGames] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    if (playerId) {
      fetchPlayerStats()
    }
  }, [playerId])

  const fetchPlayerStats = async () => {
    try {
      const [playerData, statsData, h2hData, historyData, recentData] = await Promise.all([
        get(`/players/${playerId}`),
        get(`/players/${playerId}/stats`),
        get(`/players/${playerId}/head-to-head`),
        get(`/players/${playerId}/rating-history`),
        get(`/players/${playerId}/recent-games`)
      ])

      setPlayer(playerData)
      setStats(statsData)
      setHeadToHead(h2hData || [])
      setRatingHistory(historyData || [])
      setRecentGames(recentData || [])
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const getFormIcon = (won) => won ? '✅' : '❌'

  const getStreakText = (streak) => {
    if (streak > 0) return `${streak} game win streak`
    if (streak < 0) return `${Math.abs(streak)} game losing streak`
    return 'No active streak'
  }

  if (!player || !stats) {
    return error
      ? <div className="app"><ErrorBanner message={error} onRetry={fetchPlayerStats} /></div>
      : <div>Loading...</div>
  }

  return (
    <div className="app">
      <h1>📊 Player Stats</h1>
      <Navigation />
      <div className="container">

        {/* Player Overview */}
        <div className="section">
          <h2>{player.name}</h2>
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '20px', marginBottom: '20px'}}>
            <div className="stat-card">
              <h3>Current Rating</h3>
              <div style={{fontSize: '2em', fontWeight: 'bold', color: '#2c3e50'}}>{Math.round(player.rating)}</div>
            </div>
            <div className="stat-card">
              <h3>Games Played</h3>
              <div style={{fontSize: '2em', fontWeight: 'bold', color: '#2c3e50'}}>{stats.total_games}</div>
            </div>
            <div className="stat-card">
              <h3>Win Rate</h3>
              <div style={{fontSize: '2em', fontWeight: 'bold', color: stats.win_rate >= 0.5 ? '#27ae60' : '#e74c3c'}}>
                {(stats.win_rate * 100).toFixed(1)}%
              </div>
            </div>
            <div className="stat-card">
              <h3>Current Streak</h3>
              <div style={{fontSize: '1.2em', fontWeight: 'bold', color: stats.current_streak > 0 ? '#27ae60' : '#e74c3c'}}>
                {getStreakText(stats.current_streak)}
              </div>
            </div>
          </div>
        </div>

        {/* Recent Form */}
        <div className="section">
          <h2>Recent Form (Last 5 Games)</h2>
          <div style={{display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '10px'}}>
            {recentGames.slice(0, 5).map((game, index) => (
              <span key={index} style={{fontSize: '1.5em'}}>
                {getFormIcon(game.won)}
              </span>
            ))}
            {recentGames.length < 5 && (
              <span style={{color: '#95a5a6', marginLeft: '10px'}}>
                ({recentGames.length} games played)
              </span>
            )}
          </div>
          <div style={{fontSize: '0.9em', color: '#7f8c8d'}}>
            Recent record: {recentGames.filter(g => g.won).length}W - {recentGames.filter(g => !g.won).length}L
          </div>
        </div>

        {/* Rating History Chart */}
        <div className="section">
          <h2>Rating History</h2>
          <div style={{height: '400px', padding: '20px'}}>
            {ratingHistory.length > 1 ? (
              <Line
                data={{
                  labels: ratingHistory.map(point => new Date(point.date).toLocaleDateString()),
                  datasets: [
                    {
                      label: 'Rating',
                      data: ratingHistory.map(point => point.rating),
                      borderColor: '#3498db',
                      backgroundColor: 'rgba(52, 152, 219, 0.1)',
                      fill: true,
                      tension: 0.1,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: {
                      display: false,
                    },
                    title: {
                      display: false,
                    },
                  },
                  scales: {
                    y: {
                      beginAtZero: false,
                      title: {
                        display: true,
                        text: 'Rating'
                      }
                    },
                    x: {
                      title: {
                        display: true,
                        text: 'Date'
                      }
                    }
                  },
                }}
              />
            ) : (
              <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#7f8c8d'}}>
                Not enough games for rating history
              </div>
            )}
          </div>
        </div>

        {/* Head-to-Head Records */}
        <div className="section">
          <h2>Head-to-Head Records</h2>
          {headToHead.length > 0 ? (
            <table>
              <thead>
                <tr>
                  <th>Opponent</th>
                  <th>Games</th>
                  <th>Wins</th>
                  <th>Losses</th>
                  <th>Win Rate</th>
                  <th>Last Result</th>
                </tr>
              </thead>
              <tbody>
                {headToHead.map(h2h => (
                  <tr key={h2h.opponent_id}>
                    <td>{h2h.opponent_name}</td>
                    <td>{h2h.total_games}</td>
                    <td style={{color: '#27ae60'}}>{h2h.wins}</td>
                    <td style={{color: '#e74c3c'}}>{h2h.losses}</td>
                    <td style={{color: h2h.win_rate >= 0.5 ? '#27ae60' : '#e74c3c'}}>
                      {(h2h.win_rate * 100).toFixed(1)}%
                    </td>
                    <td>{getFormIcon(h2h.last_result === 'win')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div style={{textAlign: 'center', color: '#7f8c8d', padding: '40px'}}>
              No head-to-head records available
            </div>
          )}
        </div>

        {/* Additional Stats */}
        <div className="section">
          <h2>Additional Statistics</h2>
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '20px'}}>
            <div className="stat-card">
              <h3>Peak Rating</h3>
              <div style={{fontSize: '1.5em', fontWeight: 'bold'}}>{Math.round(stats.peak_rating)}</div>
              <div style={{fontSize: '0.8em', color: '#7f8c8d'}}>
                {stats.peak_rating_date && `Achieved on ${new Date(stats.peak_rating_date).toLocaleDateString()}`}
              </div>
            </div>
            <div className="stat-card">
              <h3>Longest Win Streak</h3>
              <div style={{fontSize: '1.5em', fontWeight: 'bold', color: '#27ae60'}}>{stats.longest_win_streak}</div>
            </div>
            <div className="stat-card">
              <h3>Longest Losing Streak</h3>
              <div style={{fontSize: '1.5em', fontWeight: 'bold', color: '#e74c3c'}}>{stats.longest_losing_streak}</div>
            </div>
            <div className="stat-card">
              <h3>Average Rating Change</h3>
              <div style={{fontSize: '1.5em', fontWeight: 'bold'}}>
                {stats.avg_rating_change > 0 ? '+' : ''}{stats.avg_rating_change?.toFixed(1)}
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  )
}

export default PlayerStats
