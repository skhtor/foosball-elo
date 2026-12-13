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
    get('/tournaments', readOnly ? undefined : { include_archived: 'true' })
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
  }, [attempt, readOnly])

  const load = () => setAttempt((n) => n + 1)

  return (
    <div className="app">
      <Navigation />
      <main className="tournament">
        <header className="tournament-header">
          <h1>Tournaments</h1>
          {!readOnly && active(list || []).length > 0 && <Link className="btn btn-primary" to="/tournaments/new">New tournament</Link>}
        </header>
        <ErrorBanner message={error} onRetry={load} />

        {list === null && !error && <p className="muted">Loading tournaments...</p>}

        {list && active(list).length === 0 && (
          <section className="empty">
            <p>{archivedOf(list).length > 0 ? 'No active tournaments.' : 'No tournaments yet.'}</p>
            {!readOnly && (
              <>
                <p className="muted">Start one with the players you have.</p>
                <Link className="btn btn-primary" to="/tournaments/new">New tournament</Link>
              </>
            )}
          </section>
        )}

        {list && active(list).length > 0 && (
          <ul className="tournament-list">
            {active(list).map((t) => (
              <TournamentRow key={t.id} t={t} />
            ))}
          </ul>
        )}

        {list && archivedOf(list).length > 0 && (
          <section className="section" aria-labelledby="archived-title">
            <h2 id="archived-title">Archived ({archivedOf(list).length})</h2>
            <p className="muted">Hidden from the list above. Their games still count towards ratings.</p>
            <ul className="tournament-list">
              {archivedOf(list).map((t) => (
                <TournamentRow key={t.id} t={t} />
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  )
}

const active = (list) => list.filter((t) => !t.archived_at)
const archivedOf = (list) => list.filter((t) => t.archived_at)

function TournamentRow({ t }) {
  return (
    <li>
      <Link to={`/tournaments/${t.id}`} className="tournament-list-item">
        <span className="tournament-list-name">{t.name}</span>
        <span className="muted">
          {new Date(t.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
          {' · '}{FORMAT_LABELS[t.format]} · {t.entrant_count} {t.format === 'rotating_partners' ? 'players' : 'teams'}
        </span>
        <span className={t.finished ? 'muted' : 'status-live'}>{stageText(t)}</span>
      </Link>
    </li>
  )
}

export default TournamentList
