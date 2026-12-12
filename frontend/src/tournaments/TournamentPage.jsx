import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Navigation from '../Navigation'
import ErrorBanner from '../components/ErrorBanner'
import Toast from '../components/Toast'
import ConfirmDialog from '../components/ConfirmDialog'
import { ApiError, del, errorMessage, get, post, put } from '../api'
import { FORMAT_LABELS, matchById, namesById, stageText } from './format'
import NextUp from './NextUp'
import KnockoutCut from './KnockoutCut'
import Bracket from './Bracket'
import StandingsTable from './StandingsTable'
import MatchList from './MatchList'
import MatchDialog from './MatchDialog'
import useTournamentEvents from './useTournamentEvents'
import '../tournaments.css'

// One tournament. Organizers enter results here; with readOnly it is the
// spectator view.
//
//   tap "Ann won" -> POST result -> toast (Undo / Add score)
//   open a match  -> MatchDialog -> PUT result --409 undone--> ConfirmDialog -> PUT ?confirm=true
//                                -> Undo      --409 undone--> ConfirmDialog -> DELETE ?confirm=true
function TournamentPage({ readOnly = false }) {
  const { tournamentId } = useParams()
  const [t, setT] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(null)
  const [toast, setToast] = useState(null) // { matchId, message }
  const [dialog, setDialog] = useState(null) // { matchId, focusScore }
  const [dialogError, setDialogError] = useState('')
  const [confirm, setConfirm] = useState(null) // { kind, match, winner, scores, undone }
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleted, setDeleted] = useState(false) // deleted by someone else while open
  const deletingRef = useRef(false)
  const navigate = useNavigate()

  const base = `/tournaments/${tournamentId}`

  // keepError: refetch after a failed action without hiding why it failed.
  const load = useCallback(async ({ keepError = false } = {}) => {
    try {
      setT(await get(base))
      if (!keepError) setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [base])

  useEffect(() => {
    load()
  }, [load])

  const live = useTournamentEvents(tournamentId, t?.version ?? null, {
    onStale: () => load({ keepError: true }),
    // Our own delete navigates away; don't flash the deleted state first.
    onDeleted: () => {
      if (!deletingRef.current) setDeleted(true)
    },
  })

  const run = async (fn) => {
    setBusy(true)
    try {
      return await fn()
    } finally {
      setBusy(false)
    }
  }

  // --- actions ---

  const record = (matchId, winnerId) =>
    run(async () => {
      try {
        const next = await post(`${base}/matches/${matchId}/result`, { winner_entrant_id: winnerId })
        setT(next)
        setError('')
        setToast({ matchId, message: `${namesById(next)[winnerId]} won.` })
      } catch (err) {
        setError(errorMessage(err))
        load({ keepError: true })
      }
    })

  const recordFromDialog = (match, winnerId, scores) =>
    run(async () => {
      try {
        setT(await post(`${base}/matches/${match.id}/result`, { winner_entrant_id: winnerId, ...scores }))
        setDialog(null)
      } catch (err) {
        setDialogError(errorMessage(err))
      }
    })

  const correct = (match, winnerId, scores, confirmed = false) =>
    run(async () => {
      const body = { winner_entrant_id: winnerId, ...(scores || {}) }
      try {
        const change = await put(`${base}/matches/${match.id}/result${confirmed ? '?confirm=true' : ''}`, body)
        setT(change.tournament)
        setDialog(null)
        setConfirm(null)
      } catch (err) {
        if (!confirmed && isUndoConflict(err)) {
          setConfirm({ kind: 'correct', match, winner: winnerId, scores, undone: err.details.undone })
          return
        }
        setConfirm(null)
        if (dialog) setDialogError(errorMessage(err))
        else setError(errorMessage(err))
      }
    })

  const undo = (match, confirmed = false) =>
    run(async () => {
      try {
        const change = await del(`${base}/matches/${match.id}/result${confirmed ? '?confirm=true' : ''}`)
        setT(change.tournament)
        setDialog(null)
        setConfirm(null)
        setToast(null)
      } catch (err) {
        if (!confirmed && isUndoConflict(err)) {
          setToast(null)
          setConfirm({ kind: 'undo', match, undone: err.details.undone })
          return
        }
        setConfirm(null)
        if (dialog) setDialogError(errorMessage(err))
        else setError(errorMessage(err))
      }
    })

  const startKnockout = () =>
    run(async () => {
      try {
        setT(await post(`${base}/knockout`))
        setTab('bracket')
        setError('')
      } catch (err) {
        setError(errorMessage(err))
        load({ keepError: true })
      }
    })

  const setArchived = (archived) =>
    run(async () => {
      try {
        setT(await post(`${base}/${archived ? 'archive' : 'unarchive'}`))
        setToast(null)
        setError('')
      } catch (err) {
        setError(errorMessage(err))
      }
    })

  const deleteTournament = () =>
    run(async () => {
      deletingRef.current = true
      try {
        await del(base)
        navigate('/tournaments')
      } catch (err) {
        deletingRef.current = false
        setConfirmDelete(false)
        setError(errorMessage(err))
      }
    })

  const saveFromDialog = (match, winnerId, scores) => {
    setDialogError('')
    if (match.winner) correct(match, winnerId, scores)
    else recordFromDialog(match, winnerId, scores)
  }

  const openMatch = readOnly ? null : (id) => {
    // An old "Undo" must not stay around while another result is being changed.
    setToast(null)
    setDialogError('')
    setDialog({ matchId: id, focusScore: false })
  }

  const dismissToast = useCallback(() => setToast(null), [])

  // --- render ---

  if (deleted) {
    return (
      <div className="app">
        <Navigation />
        <main>
          <h1>This tournament was deleted</h1>
          <p><Link to="/tournaments" className="back-link">‹ Back to tournaments</Link></p>
        </main>
      </div>
    )
  }

  if (!t) {
    return (
      <div className="app">
        <Navigation />
        <main>
          {error ? <ErrorBanner message={error} onRetry={() => load()} /> : <p className="muted">Loading tournament...</p>}
        </main>
      </div>
    )
  }

  const names = namesById(t)
  // Archived tournaments are read-only until restored.
  const locked = readOnly || Boolean(t.archived_at)
  const gameCount = t.matches.filter((m) => m.game_id).length
  const hasRR = t.format !== 'knockout'
  const hasKO = t.format !== 'round_robin'
  const showCut = t.format === 'round_robin_knockout' && t.stage === 'round_robin' && t.next_match_ids.length === 0
  // While the cut panel shows the final table, don't show it a second time.
  const tabs = [
    ...(hasKO ? [['bracket', 'Bracket']] : []),
    ...(hasRR && !showCut ? [['table', 'Table']] : []),
    ['games', 'Games'],
  ]
  const preferred = tab || (t.stage === 'knockout' ? 'bracket' : hasRR ? 'table' : 'bracket')
  const activeTab = tabs.some(([k]) => k === preferred) ? preferred : 'games'

  const dialogMatch = dialog && matchById(t, dialog.matchId)

  return (
    <div className="app">
      <Navigation />
      <main className="tournament">
        <p><Link to="/tournaments" className="back-link">‹ Tournaments</Link></p>
        <header className="tournament-header">
          <h1>{t.name}</h1>
          <p className="muted">
            {FORMAT_LABELS[t.format]} · {t.game_type === 'doubles' ? 'Doubles' : 'Singles'} · {stageText(t)}
          </p>
          {live !== 'off' && (
            <p className={live === 'live' ? 'status-live' : 'muted'} aria-live="polite">
              {live === 'live' ? 'Live' : 'Reconnecting...'}
            </p>
          )}
        </header>

        <ErrorBanner message={error} onDismiss={() => setError('')} />

        {t.archived_at && (
          <div className="notice" role="note">
            <p>
              <strong>Archived.</strong> Hidden from the tournament list and read-only. Its games still count towards ratings.
            </p>
            {!readOnly && (
              <div className="button-row">
                <button type="button" className="btn btn-secondary" onClick={() => setArchived(false)} disabled={busy}>
                  Restore tournament
                </button>
              </div>
            )}
          </div>
        )}

        {t.finished && (
          <section className="champion" aria-label="Result">
            {t.champion_name ? (
              <p className="champion-text">Champion: <strong>{t.champion_name}</strong></p>
            ) : (
              <p className="champion-text">Finished, with a shared first place.</p>
            )}
          </section>
        )}

        {showCut ? (
          <KnockoutCut tournament={t} readOnly={locked} busy={busy} onStart={startKnockout} />
        ) : (
          <NextUp tournament={t} readOnly={locked} busy={busy} onRecord={record} />
        )}

        <div role="tablist" aria-label="Tournament views" className="tabs">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`tab-${key}`}
              aria-selected={activeTab === key}
              aria-controls={`panel-${key}`}
              className={`tab${activeTab === key ? ' tab-active' : ''}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`} className="tab-panel">
          {activeTab === 'bracket' && <Bracket tournament={t} onSelectMatch={locked ? null : openMatch} />}
          {activeTab === 'table' && <StandingsTable tournament={t} />}
          {activeTab === 'games' && <MatchList tournament={t} onSelectMatch={locked ? null : openMatch} />}
        </div>

        {!readOnly && (
          <section className="section manage" aria-labelledby="manage-title">
            <h2 id="manage-title">Manage tournament</h2>
            <p className="muted">
              Archive hides it from the list and keeps its games in the ratings. Delete removes it and its games.
            </p>
            <div className="button-row">
              {!t.archived_at && (
                <button type="button" className="btn btn-secondary" onClick={() => setArchived(true)} disabled={busy}>
                  Archive tournament
                </button>
              )}
              <button type="button" className="btn btn-danger-quiet" onClick={() => setConfirmDelete(true)} disabled={busy}>
                Delete tournament
              </button>
            </div>
          </section>
        )}
      </main>

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete ${t.name}?`}
          cancelLabel="Keep tournament"
          confirmLabel="Delete tournament"
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={deleteTournament}
        >
          <p>
            {gameCount === 0
              ? 'No games have been played, so ratings are not affected.'
              : `This deletes the tournament and its ${gameCount} game${gameCount === 1 ? '' : 's'}. Everyone's ratings are recalculated as if those games were never played.`}
          </p>
          <p>This can't be undone. To hide it but keep the results, archive it instead.</p>
        </ConfirmDialog>
      )}

      {toast && (
        <Toast
          message={toast.message}
          onDismiss={dismissToast}
          actions={[
            { label: 'Undo', onClick: () => { const m = matchById(t, toast.matchId); setToast(null); if (m) undo(m) } },
            { label: 'Add score', onClick: () => { setToast(null); setDialogError(''); setDialog({ matchId: toast.matchId, focusScore: true }) } },
          ]}
        />
      )}

      {dialogMatch && !confirm && (
        <MatchDialog
          key={dialogMatch.id}
          tournament={t}
          match={dialogMatch}
          focusScore={dialog.focusScore}
          busy={busy}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSave={saveFromDialog}
          onUndo={(m) => undo(m)}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === 'correct' ? `Change the winner of ${confirm.match.label}?` : `Undo the result of ${confirm.match.label}?`}
          cancelLabel={confirm.kind === 'correct' ? 'Keep original result' : 'Keep result'}
          confirmLabel={
            confirm.kind === 'correct'
              ? `Change and undo ${confirm.undone.length}`
              : `Undo and clear ${confirm.undone.length}`
          }
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() =>
            confirm.kind === 'correct'
              ? correct(confirm.match, confirm.winner, confirm.scores, true)
              : undo(confirm.match, true)
          }
        >
          {confirm.kind === 'correct' && (
            <p>
              {names[confirm.match.winner]} won. You're changing it to {names[confirm.winner]}.
            </p>
          )}
          <p>
            {confirm.kind === 'correct'
              ? 'This will undo these matches, which were played with the wrong team:'
              : 'This will also undo these matches:'}
          </p>
          <ul className="undone-list">
            {confirm.undone.map((u) => (
              <li key={u.match_id}>
                {u.label}: {names[u.entrant_a] || 'TBD'} vs {names[u.entrant_b] || 'TBD'}
              </li>
            ))}
          </ul>
          <p>Ratings are recalculated. Undone matches will need to be played again.</p>
        </ConfirmDialog>
      )}
    </div>
  )
}

function isUndoConflict(err) {
  return err instanceof ApiError && err.status === 409 && Array.isArray(err.details?.undone)
}

export default TournamentPage
