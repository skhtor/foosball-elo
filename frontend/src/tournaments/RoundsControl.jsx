import { useId, useState } from 'react'

const MAX_ROUNDS = 15

// Change how many rounds a rotating partners event plays: add rounds, or end
// early. The server refuses to remove rounds that already have results.
function RoundsControl({ tournament, busy, onSave }) {
  const id = useId()
  const t = tournament
  const [value, setValue] = useState(String(t.rounds))
  const [error, setError] = useState('')
  const minimum = Math.max(1, ...(t.rotating_matches || []).filter((m) => m.game_id).map((m) => m.round))

  const submit = (e) => {
    e.preventDefault()
    const n = Number(value)
    if (!Number.isInteger(n) || n < minimum || n > MAX_ROUNDS) {
      return setError(`Choose between ${minimum} and ${MAX_ROUNDS} rounds.`)
    }
    setError('')
    onSave(n)
  }

  return (
    <form className="rounds-control" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={id}>Rounds</label>
        <input id={id} type="number" inputMode="numeric" min={minimum} max={MAX_ROUNDS} value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
      <p className="muted">
        Add rounds to keep playing, or lower it to end early. Round {t.current_round} is under way, and rounds with results can't be removed.
      </p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <button type="submit" className="btn btn-secondary" disabled={busy || Number(value) === t.rounds}>
        Change rounds
      </button>
    </form>
  )
}

export default RoundsControl
