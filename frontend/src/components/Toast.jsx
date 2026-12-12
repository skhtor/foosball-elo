import { useEffect, useRef, useState } from 'react'

// A short-lived message with actions, e.g. "Ann won. Undo". It disappears after
// `duration` ms, but the timer pauses while the pointer is over it or it has
// keyboard focus, so nobody loses the Undo button mid-reach.
function Toast({ message, actions = [], duration = 8000, onDismiss }) {
  const [paused, setPaused] = useState(false)
  const remaining = useRef(duration)
  const startedAt = useRef(0)

  useEffect(() => {
    if (paused) return undefined
    startedAt.current = Date.now()
    const timer = setTimeout(() => onDismiss?.(), remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current -= Date.now() - startedAt.current
    }
  }, [paused, onDismiss])

  return (
    <div
      className="toast"
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false)
      }}
    >
      <span className="toast-message">{message}</span>
      {actions.map((a) => (
        <button key={a.label} type="button" className="btn btn-toast" onClick={a.onClick}>
          {a.label}
        </button>
      ))}
    </div>
  )
}

export default Toast
