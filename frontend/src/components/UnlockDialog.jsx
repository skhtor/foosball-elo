import { useEffect, useRef, useState } from 'react'
import { UNLOCK_EVENT, cancelUnlock, finishUnlock, setToken } from '../api'

// Asks for the write token when a change needs it. Mount once near the app root.
function UnlockDialog() {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('missing')
  const [value, setValue] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    const onNeeded = (e) => {
      setReason(e.detail?.reason || 'missing')
      setValue('')
      setOpen(true)
    }
    window.addEventListener(UNLOCK_EVENT, onNeeded)
    return () => window.removeEventListener(UNLOCK_EVENT, onNeeded)
  }, [])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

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
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.4)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
      }}
      onKeyDown={(e) => e.key === 'Escape' && close()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="unlock-title"
        onSubmit={submit}
        style={{ background: 'white', padding: '24px', borderRadius: '8px', width: 'min(420px, 92vw)' }}
      >
        <h2 id="unlock-title" style={{ marginTop: 0 }}>Unlock editing</h2>
        {reason === 'rejected' && (
          <p role="alert" style={{ color: '#7f1d1d' }}>That token didn't work. Check it and try again.</p>
        )}
        <label htmlFor="write-token" style={{ display: 'block', marginBottom: '6px' }}>Write token</label>
        <input
          id="write-token"
          ref={inputRef}
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          style={{ width: '100%', boxSizing: 'border-box', marginBottom: '16px' }}
        />
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit">Unlock</button>
        </div>
      </form>
    </div>
  )
}

export default UnlockDialog
