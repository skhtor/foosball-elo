import { useId, useRef, useState } from 'react'

// Search-as-you-type player picker with a visible label (an ARIA combobox).
// Arrow keys move through matches, Enter picks, Escape closes.
// `context` is read by screen readers before the label ("Team 1 Player") when
// the visible group heading already says it.
function PlayerPicker({ label, context, players, value, onChange, exclude = [] }) {
  const id = useId()
  const listId = `${id}-list`
  const selected = players.find((p) => p.id === value)
  const [text, setText] = useState(selected?.name || '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const blurTimer = useRef(null)

  // Keep the text in step when the value is cleared or set from outside.
  const shownText = open ? text : selected?.name || ''

  const matches = players
    .filter((p) => !exclude.includes(p.id) || p.id === value)
    .filter((p) => p.name.toLowerCase().includes((open ? text : '').trim().toLowerCase()))

  const pick = (p) => {
    onChange(p.id)
    setText(p.name)
    setOpen(false)
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, matches.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && open && matches[active]) {
      e.preventDefault()
      pick(matches[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="field picker">
      <label htmlFor={id}>
        {context && <span className="visually-hidden">{context} </span>}
        {label}
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[active] ? `${id}-opt-${matches[active].id}` : undefined}
        autoComplete="off"
        value={shownText}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          setActive(0)
          if (!e.target.value) onChange(null)
        }}
        onFocus={() => {
          setText('')
          setOpen(true)
          setActive(0)
        }}
        onBlur={() => {
          blurTimer.current = setTimeout(() => setOpen(false), 120)
        }}
        onKeyDown={onKeyDown}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label={context ? `${context} ${label}` : label} className="picker-list">
          {matches.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-opt-${p.id}`}
              role="option"
              aria-selected={i === active}
              className="picker-option"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(p)}
            >
              <span>{p.name}</span>
              <span className="muted">{p.rating}</span>
            </li>
          ))}
          {matches.length === 0 && <li className="picker-empty">No players match.</li>}
        </ul>
      )}
    </div>
  )
}

export default PlayerPicker
