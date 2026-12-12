import { useEffect, useId, useRef, useState } from 'react'
import { UNLOCK_EVENT, cancelUnlock, finishUnlock, setToken } from '../api'
import Modal from './Modal'

// Asks for the write token when a change needs it. Mount once near the app root.
function UnlockDialog() {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('missing')
  const [value, setValue] = useState('')
  const inputRef = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const onNeeded = (e) => {
      setReason(e.detail?.reason || 'missing')
      setValue('')
      setOpen(true)
    }
    window.addEventListener(UNLOCK_EVENT, onNeeded)
    return () => window.removeEventListener(UNLOCK_EVENT, onNeeded)
  }, [])

  if (!open) return null

  const close = () => {
    setOpen(false)
    cancelUnlock()
  }

  const submit = (e) => {
    e.preventDefault()
    const token = value.trim()
    if (!token) return
    setToken(token)
    setOpen(false)
    finishUnlock()
  }

  return (
    <Modal labelledBy={titleId} onClose={close} initialFocus={inputRef}>
      <form onSubmit={submit} className="modal-body">
        <h2 id={titleId} className="modal-title">Unlock editing</h2>
        <p className="muted">Changes need the write token. It's saved in this browser.</p>
        {reason === 'rejected' && (
          <p role="alert" className="form-error">That token didn't work. Check it and try again.</p>
        )}
        <div className="field">
          <label htmlFor="write-token">Write token</label>
          <input
            id="write-token"
            ref={inputRef}
            type="password"
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
          <button type="submit" className="btn btn-primary">Unlock</button>
        </div>
      </form>
    </Modal>
  )
}

export default UnlockDialog
