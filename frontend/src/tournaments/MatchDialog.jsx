import { useId, useRef, useState } from 'react'
import Modal from '../components/Modal'
import { namesById } from './format'

// Enter, correct or undo one match's result. Scores are optional: leave both
// empty to record just the winner. With focusScore, the winner's score starts
// at 10 and the loser's field has focus (the "Add score" path).
function MatchDialog({ tournament, match, focusScore = false, busy, error, onClose, onSave, onUndo }) {
  const names = namesById(tournament)
  const titleId = useId()
  const played = Boolean(match.winner)
  const loserRef = useRef(null)

  const [winner, setWinner] = useState(match.winner || null)
  const initial = (side) => {
    if (match.score_recorded) return String(side === 'a' ? match.score_a : match.score_b)
    if (focusScore && match.winner) return (side === 'a') === (match.winner === match.entrant_a) ? '10' : ''
    return ''
  }
  const [scoreA, setScoreA] = useState(initial('a'))
  const [scoreB, setScoreB] = useState(initial('b'))
  const [localError, setLocalError] = useState('')

  const loserSide = winner === match.entrant_a ? 'b' : 'a'

  const submit = (e) => {
    e.preventDefault()
    setLocalError('')
    if (!winner) return setLocalError('Choose the winner.')
    const a = scoreA.trim()
    const b = scoreB.trim()
    if ((a === '') !== (b === '')) return setLocalError('Enter both scores, or leave both empty.')
    let scores = null
    if (a !== '') {
      const na = Number(a)
      const nb = Number(b)
      if (!Number.isInteger(na) || !Number.isInteger(nb) || na < 0 || nb < 0) return setLocalError('Scores must be whole numbers, 0 or more.')
      if (na === nb) return setLocalError('Scores cannot be tied.')
      if ((na > nb) !== (winner === match.entrant_a)) return setLocalError('The winner must have the higher score.')
      scores = { score_a: na, score_b: nb }
    }
    onSave(match, winner, scores)
  }

  const field = (side, value, setValue) => {
    const id = `${titleId}-${side}`
    const teamId = side === 'a' ? match.entrant_a : match.entrant_b
    return (
      <div className="field">
        <label htmlFor={id}>{names[teamId]} score</label>
        <input
          id={id}
          ref={side === loserSide ? loserRef : undefined}
          type="number"
          inputMode="numeric"
          min="0"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
    )
  }

  return (
    <Modal labelledBy={titleId} onClose={onClose} initialFocus={focusScore ? loserRef : undefined}>
      <form onSubmit={submit} className="match-form">
        <h2 id={titleId} className="modal-title">{match.label}</h2>

        <fieldset className="winner-choice">
          <legend>Winner</legend>
          {[match.entrant_a, match.entrant_b].map((id) => (
            <label key={id} className={`choice${winner === id ? ' choice-selected' : ''}`}>
              <input type="radio" name={`${titleId}-winner`} checked={winner === id} onChange={() => setWinner(id)} />
              {names[id]}
            </label>
          ))}
        </fieldset>

        <p className="muted">Scores are optional.</p>
        <div className="score-fields">
          {field('a', scoreA, setScoreA)}
          {field('b', scoreB, setScoreB)}
        </div>

        {(localError || error) && <p role="alert" className="form-error">{localError || error}</p>}

        <div className="modal-actions">
          {played && onUndo && (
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

export default MatchDialog
