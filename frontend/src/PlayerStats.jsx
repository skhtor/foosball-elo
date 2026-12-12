import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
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
  Legend,
  Filler // draws the shaded area under the line (fill: true); was missing before
)


function PlayerStats() {
  const { playerId } = useParams()
  const [player, setPlayer] = useState(null)
  const [stats, setStats] = useState(null)
  const [headToHead, setHeadToHead] = useState([])
  const [ratingHistory, setRatingHistory] = useState([])
  const [recentGames, setRecentGames] = useState([])
  const [error, setError] = useState('')


  const fetchPlayerStats = useCallback(async () => {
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
  }, [playerId])

  // Load on open and when moving to another player (head-to-head links).
  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => !cancelled && fetchPlayerStats())
    return () => {
      cancelled = true
    }
  }, [fetchPlayerStats])

  const getStreakText = (streak) => {
    if (streak > 0) return `Won ${streak} in a row`
    if (streak < 0) return `Lost ${Math.abs(streak)} in a row`
    return 'None'
  }

  if (!player || !stats) {
    return (
      <div className="app">
        <Navigation />
        <main className="page">
          {error ? <ErrorBanner message={error} onRetry={fetchPlayerStats} /> : <p className="muted">Loading player...</p>}
        </main>
      </div>
    )
  }

  const recent = recentGames.slice(0, 5)
  const pct = (x) => `${(x * 100).toFixed(0)}%`

  return (
    <div className="app">
      <Navigation />
      <main className="page">
        <div className="page-header">
          <h1>{player.name}</h1>
          <p>{stats.total_games} games played</p>
        </div>

        <section aria-label="Summary">
          <dl className="stat-grid">
            <div className="stat">
              <dt>Rating</dt>
              <dd>{Math.round(player.rating)}</dd>
            </div>
            <div className="stat">
              <dt>Win rate</dt>
              <dd className={stats.win_rate >= 0.5 ? 'win' : 'loss'}>{pct(stats.win_rate)}</dd>
            </div>
            <div className="stat">
              <dt>Current streak</dt>
              <dd className="stat-text">{getStreakText(stats.current_streak)}</dd>
            </div>
            <div className="stat">
              <dt>Peak rating</dt>
              <dd>
                {Math.round(stats.peak_rating)}
                {stats.peak_rating_date && <small>{new Date(stats.peak_rating_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</small>}
              </dd>
            </div>
          </dl>
        </section>

        <section className="section" aria-labelledby="form-title">
          <h2 id="form-title">Recent form</h2>
          {recent.length === 0 ? (
            <p className="muted">No games yet.</p>
          ) : (
            <>
              <ol className="form-guide" aria-label="Last games, newest first">
                {recent.map((game) => (
                  <li key={game.game_id}>
                    <span
                      className={`form-badge ${game.won ? 'form-badge-win' : 'form-badge-loss'}`}
                      title={`${game.won ? 'Won' : 'Lost'} vs ${game.opponent}`}
                    >
                      <span aria-hidden="true">{game.won ? 'W' : 'L'}</span>
                      <span className="visually-hidden">{game.won ? 'Won' : 'Lost'} against {game.opponent}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="muted">
                Last {recent.length}: {recent.filter(g => g.won).length} won, {recent.filter(g => !g.won).length} lost
              </p>
            </>
          )}
        </section>

        <section className="section" aria-labelledby="history-title">
          <h2 id="history-title">Rating history</h2>
          <div className="chart">
            {ratingHistory.length > 1 ? (
              <Line
                aria-label={`Rating over time for ${player.name}`}
                role="img"
                data={{
                  labels: ratingHistory.map(point => new Date(point.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })),
                  datasets: [
                    {
                      label: 'Rating',
                      data: ratingHistory.map(point => point.rating),
                      borderColor: '#1f6f4a',
                      backgroundColor: 'rgba(31, 111, 74, 0.10)',
                      pointBackgroundColor: '#1f6f4a',
                      fill: true,
                      tension: 0.1,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: { display: false },
                    title: { display: false },
                  },
                  scales: {
                    y: {
                      beginAtZero: false,
                      title: { display: true, text: 'Rating', color: '#5f5f58' },
                      ticks: { color: '#5f5f58' },
                      grid: { color: '#ebe8e0' },
                    },
                    x: {
                      title: { display: true, text: 'Date', color: '#5f5f58' },
                      ticks: { color: '#5f5f58' },
                      grid: { display: false },
                    },
                  },
                }}
              />
            ) : (
              <p className="empty-state">Play at least two games to see a rating history.</p>
            )}
          </div>
        </section>

        <section className="section" aria-labelledby="h2h-title">
          <h2 id="h2h-title">Head to head</h2>
          {headToHead.length > 0 ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Opponent</th>
                    <th scope="col" className="num">Games</th>
                    <th scope="col" className="num">W–L</th>
                    <th scope="col" className="num">Win rate</th>
                    <th scope="col">Last</th>
                  </tr>
                </thead>
                <tbody>
                  {headToHead.map(h2h => (
                    <tr key={h2h.opponent_id}>
                      <th scope="row"><Link to={`/player/${h2h.opponent_id}`}>{h2h.opponent_name}</Link></th>
                      <td className="num">{h2h.total_games}</td>
                      <td className="num">{h2h.wins}–{h2h.losses}</td>
                      <td className={`num ${h2h.win_rate >= 0.5 ? 'win' : 'loss'}`}>{pct(h2h.win_rate)}</td>
                      <td className={h2h.last_result === 'win' ? 'win' : 'loss'}>{h2h.last_result === 'win' ? 'Won' : 'Lost'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty-state">No opponents yet.</p>
          )}
        </section>

        <section aria-label="More statistics">
          <dl className="stat-grid">
            <div className="stat">
              <dt>Longest win streak</dt>
              <dd className="win">{stats.longest_win_streak}</dd>
            </div>
            <div className="stat">
              <dt>Longest losing streak</dt>
              <dd className="loss">{stats.longest_losing_streak}</dd>
            </div>
            <div className="stat">
              <dt>Average change per game</dt>
              <dd>{stats.avg_rating_change > 0 ? '+' : ''}{stats.avg_rating_change?.toFixed(1)}</dd>
            </div>
          </dl>
        </section>
      </main>
    </div>
  )
}

export default PlayerStats
