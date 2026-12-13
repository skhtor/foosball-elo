import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Navigation from '../Navigation'
import ErrorBanner from '../components/ErrorBanner'
import Toast from '../components/Toast'
import ConfirmDialog from '../components/ConfirmDialog'
import { ApiError, del, errorMessage, get, post, put } from '../api'
import { FORMAT_LABELS, isRotating, matchById, namesById, rotatingMatchById, stageText, teamName } from './format'
import NextUp from './NextUp'
import KnockoutCut from './KnockoutCut'
import Bracket from './Bracket'
import StandingsTable from './StandingsTable'
import MatchList from './MatchList'
import MatchDialog from './MatchDialog'
import RotatingRound from './RotatingRound'
import RotatingRounds from './RotatingRounds'
import RotatingMatchDialog from './RotatingMatchDialog'
import PlayerStandingsTable from './PlayerStandingsTable'
import FinalCut from './FinalCut'
import RoundsControl from './RoundsControl'
import GameMinutesControl from './GameMinutesControl'
import { serverOffset, useNow } from './clock'
import useTournamentEvents from './useTournamentEvents'
import '../tournaments.css'

// One tournament. Organizers enter results here; with readOnly it is the
// spectator view.
//
//   tap "Ann won" -> POST result -> toast (Undo / Add score)
//   open a match  -> MatchDialog -> PUT result --409 undone--> ConfirmDialog -> PUT ?confirm=true
//                                -> Undo      --409 undone--> ConfirmDialog -> DELETE ?confirm=true
//
// Rotating partners: the current round's tables take both scores inline
// (POST rotating result; finishing a round draws the next one). Played games
// open RotatingMatchDialog to correct or undo; an undo that removes a later
// round's draw needs the same confirm step.
function TournamentPage({ readOnly = false }) {
  const { tournamentId } = useParams()
  const [t, setT] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(null)
  const [toast, setToast] = useState(null) // { matchId, message, rotating }
  const [dialog, setDialog] = useState(null) // { matchId, focusScore, rotating }
  const [dialogError, setDialogError] = useState('')
  const [confirm, setConfirm] = useState(null) // { kind, match, winner, scores, undone }
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleted, setDeleted] = useState(false) // deleted by someone else while open
  const [offset, setOffset] = useState(0) // server clock minus this device's
  const deletingRef = useRef(false)
  const navigate = useNavigate()

  const base = `/tournaments/${tournamentId}`

  // Keeps the newest copy: quick taps can answer out of order.
  const accept = useCallback((next) => {
    setOffset(serverOffset(next))
    setT((cur) => (!cur || !next || next.version >= cur.version ? next : cur))
  }, [])

  // keepError: refetch after a failed action without hiding why it failed.
  const load = useCallback(async ({ keepError = false } = {}) => {
    try {
      accept(await get(base))
      if (!keepError) setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [base, accept])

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

  // Tick only while a clock that matters is running.
  const anyRunning =
    Boolean(t?.game_minutes) &&
    [...(t?.matches || []), ...(t?.rotating_matches || [])].some((m) => m.clock?.running && !m.game_id)
  const now = useNow(anyRunning)

  const run = async (fn) => {
    setBusy(true)
    try {
      return await fn()
    } finally {
      setBusy(false)
    }
  }

  // --- actions ---

  // Clock buttons and score taps don't block the page: taps must not be lost
  // while an earlier one is on its way.
  const clockAction = (kind, matchId, action) =>
    post(`${base}/${kind}/${matchId}/clock`, { action })
      .then(accept)
      .catch((err) => {
        setError(errorMessage(err))
        load({ keepError: true })
      })

  const tap = (kind, matchId, team, delta) =>
    post(`${base}/${kind}/${matchId}/live-score`, { team, delta })
      .then(accept)
      .catch((err) => {
        setError(errorMessage(err))
        load({ keepError: true })
      })

  const setGameMinutes = (minutes) =>
    run(async () => {
      try {
        accept(await put(`${base}/game-minutes`, { minutes }))
        setError('')
      } catch (err) {
        setError(errorMessage(err))
      }
    })

  const record = (matchId, winnerId, scores = null) =>
    run(async () => {
      try {
        const next = await post(`${base}/matches/${matchId}/result`, { winner_entrant_id: winnerId, ...(scores || {}) })
        accept(next)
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
        accept(await post(`${base}/matches/${match.id}/result`, { winner_entrant_id: winnerId, ...scores }))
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
        accept(change.tournament)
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
        accept(change.tournament)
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

  // Returns an error message for the table's own form, or '' on success.
  const recordRotating = (match, scores) =>
    run(async () => {
      try {
        accept(await post(`${base}/rotating/${match.id}/result`, scores))
        setError('')
        setToast({
          matchId: match.id,
          rotating: true,
          message: `Saved: ${teamName(match.team_a)} ${scores.score_a}–${scores.score_b} ${teamName(match.team_b)}.`,
        })
        return ''
      } catch (err) {
        load({ keepError: true })
        return errorMessage(err)
      }
    })

  const correctRotating = (match, scores) =>
    run(async () => {
      try {
        accept(await put(`${base}/rotating/${match.id}/result`, scores))
        setDialog(null)
      } catch (err) {
        setDialogError(errorMessage(err))
      }
    })

  const undoRotating = (match, confirmed = false) =>
    run(async () => {
      try {
        const change = await del(`${base}/rotating/${match.id}/result${confirmed ? '?confirm=true' : ''}`)
        accept(change.tournament)
        setDialog(null)
        setConfirm(null)
        setToast(null)
      } catch (err) {
        if (!confirmed && isUndoConflict(err)) {
          setToast(null)
          setConfirm({ kind: 'undo-rotating', match, undone: err.details.undone })
          return
        }
        setConfirm(null)
        if (dialog) setDialogError(errorMessage(err))
        else setError(errorMessage(err))
      }
    })

  const setRounds = (rounds) =>
    run(async () => {
      try {
        accept(await put(`${base}/rounds`, { rounds }))
        setError('')
      } catch (err) {
        setError(errorMessage(err))
        load({ keepError: true })
      }
    })

  const startKnockout = () =>
    run(async () => {
      try {
        accept(await post(`${base}/knockout`))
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
        accept(await post(`${base}/${archived ? 'archive' : 'unarchive'}`))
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

  const saveRotatingFromDialog = async (match, scores) => {
    setDialogError('')
    if (match.game_id) return correctRotating(match, scores)
    const failed = await recordRotating(match, scores)
    if (failed) setDialogError(failed)
    else setDialog(null)
  }

  const openMatch = readOnly ? null : (id) => {
    // An old "Undo" must not stay around while another result is being changed.
    setToast(null)
    setDialogError('')
    setDialog({ matchId: id, focusScore: false })
  }

  const openRotating = readOnly ? null : (id) => {
    setToast(null)
    setDialogError('')
    setDialog({ matchId: id, rotating: true })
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
  const rotating = isRotating(t)
  const gameCount =
    t.matches.filter((m) => m.game_id).length + (t.rotating_matches || []).filter((m) => m.game_id).length
  const hasRR = t.format !== 'knockout'
  const hasKO = t.format !== 'round_robin'
  const showCut = t.format === 'round_robin_knockout' && t.stage === 'round_robin' && t.next_match_ids.length === 0
  // Rotating partners: every planned round drawn and played.
  const roundsDone = rotating && t.next_rotating_match_ids.length === 0 && t.current_round >= t.rounds
  const showFinalCut = rotating && t.stage === 'rotating' && Boolean(t.advance_count) && roundsDone
  // While a cut panel shows the final table, don't show it a second time.
  const tabs = rotating
    ? [
        ...(t.stage === 'knockout' ? [['bracket', 'Final']] : []),
        ...(!showFinalCut ? [['table', 'Table']] : []),
        ['rounds', 'Rounds'],
      ]
    : [
        ...(hasKO ? [['bracket', 'Bracket']] : []),
        ...(hasRR && !showCut ? [['table', 'Table']] : []),
        ['games', 'Games'],
      ]
  const preferred = tab || (t.stage === 'knockout' ? 'bracket' : hasRR ? 'table' : 'bracket')
  const activeTab = tabs.some(([k]) => k === preferred) ? preferred : tabs[tabs.length - 1][0]
  // Round results are locked once the final starts.
  const roundsLocked = locked || (rotating && t.stage !== 'rotating')

  const dialogMatch = dialog && !dialog.rotating && matchById(t, dialog.matchId)
  const dialogRotating = dialog && dialog.rotating && rotatingMatchById(t, dialog.matchId)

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

        {rotating && t.stage === 'rotating' ? (
          showFinalCut ? (
            <FinalCut tournament={t} readOnly={locked} busy={busy} onStart={startKnockout} />
          ) : (
            <RotatingRound
              tournament={t}
              readOnly={locked}
              busy={busy}
              onSave={recordRotating}
              onSelectMatch={locked ? null : openRotating}
              now={now}
              offset={offset}
              onClock={(id, action) => clockAction('rotating', id, action)}
              onTap={(id, team, delta) => tap('rotating', id, team, delta)}
            />
          )
        ) : showCut ? (
          <KnockoutCut tournament={t} readOnly={locked} busy={busy} onStart={startKnockout} />
        ) : (
          <NextUp
            tournament={t}
            readOnly={locked}
            busy={busy}
            onRecord={record}
            now={now}
            offset={offset}
            onClock={(id, action) => clockAction('matches', id, action)}
            onTap={(id, team, delta) => tap('matches', id, team, delta)}
          />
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
          {activeTab === 'table' &&
            (rotating ? <PlayerStandingsTable tournament={t} settled={t.stage === 'knockout'} /> : <StandingsTable tournament={t} />)}
          {activeTab === 'rounds' && <RotatingRounds tournament={t} onSelectMatch={roundsLocked ? null : openRotating} />}
          {activeTab === 'games' && <MatchList tournament={t} onSelectMatch={locked ? null : openMatch} />}
        </div>

        {!readOnly && (
          <section className="section manage" aria-labelledby="manage-title">
            <h2 id="manage-title">Manage tournament</h2>
            {rotating && t.stage === 'rotating' && !t.archived_at && (
              <RoundsControl key={t.rounds} tournament={t} busy={busy} onSave={setRounds} />
            )}
            {!t.finished && !t.archived_at && (
              <GameMinutesControl key={t.game_minutes ?? 'none'} tournament={t} busy={busy} onSave={setGameMinutes} />
            )}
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

      {toast && toast.rotating && (
        <Toast
          message={toast.message}
          onDismiss={dismissToast}
          actions={[
            { label: 'Undo', onClick: () => { const m = rotatingMatchById(t, toast.matchId); setToast(null); if (m) undoRotating(m) } },
          ]}
        />
      )}

      {toast && !toast.rotating && (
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

      {dialogRotating && !confirm && (
        <RotatingMatchDialog
          key={dialogRotating.id}
          match={dialogRotating}
          busy={busy}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSave={saveRotatingFromDialog}
          onUndo={(m) => undoRotating(m)}
        />
      )}

      {confirm && confirm.kind === 'undo-rotating' && (
        <ConfirmDialog
          title={`Undo the result of ${confirm.match.label}?`}
          cancelLabel="Keep result"
          confirmLabel={`Undo and remove round ${confirm.match.round + 1}`}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => undoRotating(confirm.match, true)}
        >
          <p>
            Round {confirm.match.round + 1} was drawn from the standings after this game. Undoing it removes that draw:
          </p>
          <ul className="undone-list">
            {confirm.undone.map((u) => (
              <li key={u.match_id}>{u.label}</li>
            ))}
          </ul>
          <p>Ratings are recalculated. Round {confirm.match.round + 1} is drawn again once round {confirm.match.round} is finished.</p>
        </ConfirmDialog>
      )}

      {confirm && confirm.kind !== 'undo-rotating' && (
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
