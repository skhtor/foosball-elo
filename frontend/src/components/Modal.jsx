import { useEffect, useRef } from 'react'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// A modal dialog: traps focus, closes on Escape, and returns focus to whatever
// was focused before it opened. Pass initialFocus (a ref) to choose the first
// focused element; otherwise the first focusable one is used.
function Modal({ role = 'dialog', labelledBy, describedBy, onClose, initialFocus, children }) {
  const ref = useRef(null)

  useEffect(() => {
    const previous = document.activeElement
    const target = initialFocus?.current || ref.current?.querySelector(FOCUSABLE)
    target?.focus()
    return () => previous?.focus?.()
  }, [initialFocus])

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose?.()
      return
    }
    if (e.key !== 'Tab') return
    const items = Array.from(ref.current.querySelectorAll(FOCUSABLE))
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="modal-backdrop">
      <div
        ref={ref}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className="modal"
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  )
}

export default Modal
