import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Navigation from '../Navigation'
import ErrorBanner from '../components/ErrorBanner'
import { errorMessage, get } from '../api'
import { FORMAT_LABELS, stageText } from './format'
import '../tournaments.css'

function TournamentList({ readOnly = false }) {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')

  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    get('/tournaments')
      .then((data) => {
        if (!cancelled) {
          setList(data || [])
          setError('')
        }
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const load = () => setAttempt((n) => n + 1)

  return (
    <div className="app">
      <Navigation />
      <main className="tournament">
        <header className="tournament-header">
          <h1>Tournaments</h1>
          {!readOnly && list?.length > 0 && <Link className="btn btn-primary" to="/tournaments/new">New tournament</Link>}
        </header>
        <ErrorBanner message={error} onRetry={load} />

        {list === null && !error && <p className="muted">Loading tournaments...</p>}

        {list && list.length === 0 && (
          <section className="empty">
            <p>No tournaments yet.</p>
            {!readOnly && (
              <>
                <p className="muted">Start one with the players you have.</p>
                <Link className="btn btn-primary" to="/tournaments/new">New tournament</Link>
              </>
            )}
          </section>
        )}

        {list && list.length > 0 && (
          <ul className="tournament-list">
            {list.map((t) => (
              <li key={t.id}>
                <Link to={`/tournaments/${t.id}`} className="tournament-list-item">
                  <span className="tournament-list-name">{t.name}</span>
                  <span className="muted">
                    {new Date(t.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    {' · '}{FORMAT_LABELS[t.format]} · {t.entrant_count} teams
                  </span>
                  <span className={t.finished ? 'muted' : 'status-live'}>{stageText(t)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}

export default TournamentList
