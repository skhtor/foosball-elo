import { useEffect, useState } from 'react'
import Navigation from './Navigation'
import ErrorBanner from './components/ErrorBanner'
import RecordGame from './RecordGame'
import GameHistory from './GameHistory'
import { get, errorMessage } from './api'
import './App.css'

function Game() {
  const [players, setPlayers] = useState([])
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let live = true
    get('/players')
      .then((data) => {
        if (live) setPlayers((data || []).sort((x, y) => x.name.localeCompare(y.name)))
      })
      .catch((err) => {
        if (live) setError(errorMessage(err))
      })
    return () => { live = false }
  }, [])

  return (
    <div className="app">
      <Navigation />
      <main className="page">
        <div className="page-header">
          <h1>Games</h1>
        </div>
        <ErrorBanner message={error} onDismiss={() => setError('')} />
        <RecordGame players={players} onError={setError} onRecorded={() => setRefreshKey(k => k + 1)} />
        <GameHistory players={players} error={error} refreshKey={refreshKey} onError={setError} />
      </main>
    </div>
  )
}

export default Game
