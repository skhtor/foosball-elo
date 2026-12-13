import { useId, useRef } from 'react'
import Modal from './Modal'
import ScoreForm from './ScoreForm'

// Enter, correct or undo one game's result. The same dialog for the Games page
// and every tournament type. Pass onUndo only for a game that already has a result.
// Games with no recorded score open with empty fields ("Add score").
function ResultDialog({ title, sides, initial, played = false, busy = false, error = '', onClose, onSave, onUndo }) {
  const titleId = useId()
  const cancelRef = useRef(null)

  const actions = (
    <>
      {played && onUndo && (
        <button type="button" className="btn btn-danger-quiet form-actions-start" onClick={onUndo} disabled={busy}>
          Undo result
        </button>
      )}
      <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
    </>
  )

  return (
    <Modal labelledBy={titleId} onClose={onClose}>
      <h2 id={titleId} className="modal-title">{title}</h2>
      <ScoreForm
        sides={sides}
        initial={initial}
        busy={busy}
        error={error}
        submitLabel={played ? 'Save changes' : 'Save result'}
        onSubmit={onSave}
        actions={actions}
      />
    </Modal>
  )
}

export default ResultDialog
