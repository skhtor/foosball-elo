import { useId, useState } from 'react'

// Change or remove the time limit per game. Running clocks keep their time
// and count down to the new limit.
function GameMinutesControl({ tournament, busy, onSave }) {
  const id = useId()
  const current = tournament.game_minutes
  const [value, setValue] = useState(current ? String(current) : '')
  const [error, setError] = useState('')

  const submit = (e) => {
    e.preventDefault()
    const v = value.trim()
    if (v === '') return onSave(null)
    const n = Number(v)
    if (!Number.isInteger(n) || n < 1 || n > 60) return setError('Choose between 1 and 60 minutes, or leave it empty for no limit.')
    setError('')
    onSave(n)
  }

  const unchanged = value.trim() === (current ? String(current) : '')
  return (
    <form className="rounds-control" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={id}>Time limit per game (minutes)</label>
        <input id={id} type="number" inputMode="numeric" min="1" max="60" placeholder="No limit" value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <button type="submit" className="btn btn-secondary" disabled={busy || unchanged}>
        {value.trim() === '' && current ? 'Remove time limit' : 'Change time limit'}
      </button>
    </form>
  )
}

export default GameMinutesControl
