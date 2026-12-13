import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Navigation from '../Navigation'
import ErrorBanner from '../components/ErrorBanner'
import Toast from '../components/Toast'
import ConfirmDialog from '../components/ConfirmDialog'
import ResultDialog from '../components/ResultDialog'
import Disclosure from '../components/Disclosure'
import Podium from './Podium'
import { ApiError, del, errorMessage, get, post, put } from '../api'
import { formatLine, isRotating, matchById, namesById, rotatingMatchById, stageLine, teamName } from './format'
import NextUp from './NextUp'
import KnockoutCut from './KnockoutCut'
import Bracket from './Bracket'
import StandingsTable from './StandingsTable'
import MatchList from './MatchList'
import RotatingRound from './RotatingRound'
import RotatingRounds from './RotatingRounds'
import PlayerStandingsTable from './PlayerStandingsTable'
import FinalCut from './FinalCut'
import RoundsControl from './RoundsControl'
import useTournamentEvents from './useTournamentEvents'
import '../tournaments.css'

// One tournament. Organizers enter results here; with readOnly it is the
// spectator view.
//
//   enter both scores in "Next up" -> POST result (winner = higher score) -> toast (Undo)
//   open a match  -> ResultDialog -> PUT result --409 undone--> ConfirmDialog -> PUT ?confirm=true
//                                -> Undo      --409 undone--> ConfirmDialog -> DELETE ?confirm=true
//
// Rotating partners: the current round's tables take both scores inline
// (POST rotating result; finishing a round draws the next one). Played games
// open ResultDialog to correct or undo; an undo that removes a later
// round's draw needs the same confirm step.
function TournamentPage({ readOnly = false }) {
  const { tournamentId } = useParams()
  const [t, setT] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(null)
  const [toast, setToast] = useState(null) // { matchId, message, rotating }
  const [dialog, setDialog] = useState(null) // { matchId, rotating }
  const [dialogError, setDialogError] = useState('')
  const [confirm, setConfirm] = useState(null) // { kind, match, winner, scores, undone }
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleted, setDeleted] = useState(false) // deleted by someone else while open
  const [manageToggled, setManageToggled] = useState(null) // null: follow the default (open once finished or archived)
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

  // Returns an error message for the Next up form, or '' on success.
  const record = (match, scores) =>
    run(async () => {
      const winnerId = winnerOf(match, scores)
      try {
        const next = await post(`${base}/matches/${match.id}/result`, { winner_entrant_id: winnerId, ...scores })
        setT(next)
        setError('')
        setToast({ matchId: match.id, message: savedMessage(namesById(next), match, winnerId, scores) })
        return ''
      } catch (err) {
        load({ keepError: true })
        return errorMessage(err)
      }
    })

  const recordFromDialog = (match, winnerId, scores) =>
    run(async () => {
      try {
        const next = await post(`${base}/matches/${match.id}/result`, { winner_entrant_id: winnerId, ...scores })
        setT(next)
        setDialog(null)
        setToast({ matchId: match.id, message: savedMessage(namesById(next), match, winnerId, scores) })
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

  // Returns an error message for the table's own form, or '' on success.
  const recordRotating = (match, scores) =>
    run(async () => {
      try {
        setT(await post(`${base}/rotating/${match.id}/result`, scores))
        setError('')
        const aWon = scores.score_a > scores.score_b
        setToast({
          matchId: match.id,
          rotating: true,
          message: beatMessage(
            teamName(aWon ? match.team_a : match.team_b),
            teamName(aWon ? match.team_b : match.team_a),
            scores,
          ),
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
        setT(await put(`${base}/rotating/${match.id}/result`, scores))
        setDialog(null)
      } catch (err) {
        setDialogError(errorMessage(err))
      }
    })

  const undoRotating = (match, confirmed = false) =>
    run(async () => {
      try {
        const change = await del(`${base}/rotating/${match.id}/result${confirmed ? '?confirm=true' : ''}`)
        setT(change.tournament)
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
        setT(await put(`${base}/rounds`, { rounds }))
        setError('')
      } catch (err) {
        setError(errorMessage(err))
        load({ keepError: true })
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

  const saveFromDialog = (match, scores) => {
    setDialogError('')
    const winnerId = winnerOf(match, scores)
    if (match.winner) return correct(match, winnerId, scores)
    return recordFromDialog(match, winnerId, scores)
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
    setDialog({ matchId: id })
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
          <div className="stage-row">
            <p className="stage-line">{stageLine(t)}</p>
            {live !== 'off' && !t.finished && (
              <p className={live === 'live' ? 'status-live' : 'muted'} aria-live="polite">
                {live === 'live' && <span className="live-dot" aria-hidden="true" />}
                <span>{live === 'live' ? 'Live' : 'Reconnecting...'}</span>
              </p>
            )}
          </div>
          <p className="muted">{formatLine(t)}</p>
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

        {t.finished && <Podium tournament={t} />}

        {rotating && t.stage === 'rotating' ? (
          showFinalCut ? (
            <FinalCut tournament={t} readOnly={locked} busy={busy} onStart={startKnockout} />
          ) : (
            <RotatingRound tournament={t} readOnly={locked} busy={busy} onSave={recordRotating} onSelectMatch={locked ? null : openRotating} />
          )
        ) : showCut ? (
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
          {activeTab === 'table' &&
            (rotating ? <PlayerStandingsTable tournament={t} settled={t.stage === 'knockout'} /> : <StandingsTable tournament={t} />)}
          {activeTab === 'rounds' && <RotatingRounds tournament={t} onSelectMatch={roundsLocked ? null : openRotating} />}
          {activeTab === 'games' && <MatchList tournament={t} onSelectMatch={locked ? null : openMatch} />}
        </div>

        {!readOnly && (
          <section className="section manage" aria-label="Manage tournament">
            <Disclosure
              summary="Manage tournament"
              open={manageToggled ?? Boolean(t.finished || t.archived_at)}
              onToggle={setManageToggled}
            >
              {rotating && t.stage === 'rotating' && !t.archived_at && (
                <RoundsControl key={t.rounds} tournament={t} busy={busy} onSave={setRounds} />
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
            </Disclosure>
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
          ]}
        />
      )}

      {dialogMatch && !confirm && (
        <ResultDialog
          key={dialogMatch.id}
          title={dialogMatch.label}
          sides={[{ label: names[dialogMatch.entrant_a] }, { label: names[dialogMatch.entrant_b] }]}
          initial={dialogMatch.score_recorded ? [dialogMatch.score_a, dialogMatch.score_b] : ['', '']}
          played={Boolean(dialogMatch.winner)}
          busy={busy}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSave={(scores) => saveFromDialog(dialogMatch, scores)}
          onUndo={() => undo(dialogMatch)}
        />
      )}

      {dialogRotating && !confirm && (
        <ResultDialog
          key={dialogRotating.id}
          title={dialogRotating.label}
          sides={[{ label: teamName(dialogRotating.team_a) }, { label: teamName(dialogRotating.team_b) }]}
          initial={dialogRotating.game_id ? [dialogRotating.score_a, dialogRotating.score_b] : ['', '']}
          played={Boolean(dialogRotating.game_id)}
          busy={busy}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSave={(scores) => saveRotatingFromDialog(dialogRotating, scores)}
          onUndo={() => undoRotating(dialogRotating)}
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

// The higher score wins.
function winnerOf(match, scores) {
  return scores.score_a > scores.score_b ? match.entrant_a : match.entrant_b
}

function beatMessage(winnerName, loserName, scores) {
  const high = Math.max(scores.score_a, scores.score_b)
  const low = Math.min(scores.score_a, scores.score_b)
  return `${winnerName} beat ${loserName}, ${high}–${low}.`
}

function savedMessage(names, match, winnerId, scores) {
  const loserId = winnerId === match.entrant_a ? match.entrant_b : match.entrant_a
  return beatMessage(names[winnerId], names[loserId], scores)
}

function isUndoConflict(err) {
  return err instanceof ApiError && err.status === 409 && Array.isArray(err.details?.undone)
}

export default TournamentPage
