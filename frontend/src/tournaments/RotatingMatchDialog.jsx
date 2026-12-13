import { useId, useState } from 'react'
import Modal from '../components/Modal'
import { teamName } from './format'
import { parseRequiredScores } from './scores'

// Correct or undo a rotating partners game. Both scores are required.
function RotatingMatchDialog({ match, busy, error, onClose, onSave, onUndo }) {
  const titleId = useId()
  const [a, setA] = useState(match.game_id ? String(match.score_a) : '')
  const [b, setB] = useState(match.game_id ? String(match.score_b) : '')
  const [localError, setLocalError] = useState('')
  const played = Boolean(match.game_id)

  const submit = (e) => {
    e.preventDefault()
    const { scores, error: problem } = parseRequiredScores(a, b)
    if (problem) return setLocalError(problem)
    setLocalError('')
    onSave(match, scores)
  }

  return (
    <Modal labelledBy={titleId} onClose={onClose}>
      <form onSubmit={submit} className="match-form" noValidate>
        <h2 id={titleId} className="modal-title">{match.label}</h2>
        <p className="rotating-teams">
          <span>{teamName(match.team_a)}</span>
          <span className="vs">vs</span>
          <span>{teamName(match.team_b)}</span>
        </p>
        <div className="score-fields">
          <div className="field">
            <label htmlFor={`${titleId}-a`}>{teamName(match.team_a)} score</label>
            <input id={`${titleId}-a`} type="number" inputMode="numeric" min="0" value={a} onChange={(e) => setA(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`${titleId}-b`}>{teamName(match.team_b)} score</label>
            <input id={`${titleId}-b`} type="number" inputMode="numeric" min="0" value={b} onChange={(e) => setB(e.target.value)} />
          </div>
        </div>
        {played && <p className="muted">Rounds already drawn stay as they are.</p>}

        {(localError || error) && <p role="alert" className="form-error">{localError || error}</p>}

        <div className="modal-actions">
          {played && (
            <button type="button" className="btn btn-danger-quiet" onClick={() => onUndo(match)} disabled={busy}>
              Undo result
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {played ? 'Save changes' : 'Save result'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default RotatingMatchDialog
