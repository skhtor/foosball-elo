import { useId, useRef } from 'react'
import Modal from './Modal'

// Asks before a destructive action. The safe choice has focus by default, so
// pressing Enter never destroys anything.
function ConfirmDialog({ title, children, cancelLabel = 'Cancel', confirmLabel, onCancel, onConfirm, busy = false }) {
  const titleId = useId()
  const bodyId = useId()
  const cancelRef = useRef(null)

  return (
    <Modal role="alertdialog" labelledBy={titleId} describedBy={bodyId} onClose={onCancel} initialFocus={cancelRef}>
      <h2 id={titleId} className="modal-title">{title}</h2>
      <div id={bodyId} className="modal-body">{children}</div>
      <div className="modal-actions">
        <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={busy}>
          {busy ? 'Working...' : confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

export default ConfirmDialog
