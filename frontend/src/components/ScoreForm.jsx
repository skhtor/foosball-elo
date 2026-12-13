import { useId, useRef, useState } from 'react'
import ScoreField from './ScoreField'
import { parseRequiredScores, scorePreview } from '../tournaments/scores'

// Two score fields, one result. The same form for every game type and every
// place a result is entered or corrected. The winner is whoever has the higher
// score. The Save button stays enabled; a bad entry shows its message under the
// fields and moves focus to the field to fix. While saving it reads "Saving...".
//
//   sides   [{ label }, { label }]  names shown in the field labels and preview
//   initial [a, b]                  starting values (numbers or strings)
//   onSubmit({ score_a, score_b })  may return a promise; a returned string is shown as the error
//   actions                         extra buttons placed before Save (Cancel, Undo)
function ScoreForm({ sides, initial = ['', ''], submitLabel = 'Save result', busy = false, error = '', onSubmit, actions = null, autoFocus = false, className = '' }) {
  const id = useId()
  const [a, setA] = useState(initial[0] === '' || initial[0] == null ? '' : String(initial[0]))
  const [b, setB] = useState(initial[1] === '' || initial[1] == null ? '' : String(initial[1]))
  const [local, setLocal] = useState('')
  const refA = useRef(null)
  const refB = useRef(null)
  const errorId = `${id}-error`
  const previewId = `${id}-preview`

  const submit = async (e) => {
    e.preventDefault()
    const result = parseRequiredScores(a, b)
    if (result.error) {
      setLocal(result.error)
      ;(result.field === 'b' ? refB : refA).current?.focus()
      return
    }
    setLocal('')
    const failed = await onSubmit(result.scores)
    if (typeof failed === 'string' && failed) setLocal(failed)
  }

  const shown = local || error
  const preview = scorePreview(sides[0].label, sides[1].label, a, b)
  const describedBy = shown ? errorId : undefined

  return (
    <form className={`score-form ${className}`.trim()} onSubmit={submit} noValidate>
      <div className="score-pair">
        <ScoreField id={`${id}-a`} label={`${sides[0].label} score`} value={a} onChange={setA} inputRef={refA} describedBy={describedBy} invalid={Boolean(local)} />
        <ScoreField id={`${id}-b`} label={`${sides[1].label} score`} value={b} onChange={setB} inputRef={refB} describedBy={describedBy} invalid={Boolean(local)} />
      </div>
      <p id={previewId} className="score-preview" aria-live="polite">{preview}</p>
      {shown && <p id={errorId} role="alert" className="form-error">{shown}</p>}
      <div className="form-actions">
        {actions}
        <button type="submit" className="btn btn-primary" disabled={busy} autoFocus={autoFocus}>
          {busy ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  )
}

export default ScoreForm
