import { useId, useState } from 'react'

// A summary row that shows or hides a panel. The row is a real button with a
// 44px touch target and aria-expanded. Pass `open` and `onToggle` to control it
// (e.g. open by default once a tournament is finished), or `defaultOpen` to let
// it keep its own state.
function Disclosure({ summary, children, open, onToggle, defaultOpen = false, className = '' }) {
  const panelId = useId()
  const [inner, setInner] = useState(defaultOpen)
  const controlled = open !== undefined
  const isOpen = controlled ? open : inner

  const toggle = () => {
    if (!controlled) setInner(!isOpen)
    onToggle?.(!isOpen)
  }

  return (
    <div className={`disclosure${isOpen ? ' disclosure-open' : ''} ${className}`.trim()}>
      <button type="button" className="disclosure-summary" aria-expanded={isOpen} aria-controls={panelId} onClick={toggle}>
        <span className="disclosure-chevron" aria-hidden="true" />
        <span>{summary}</span>
      </button>
      <div id={panelId} className="disclosure-panel" hidden={!isOpen}>
        {children}
      </div>
    </div>
  )
}

export default Disclosure
