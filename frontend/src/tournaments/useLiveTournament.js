import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage, get } from '../api'
import useTournamentEvents from './useTournamentEvents'

const POLL_MS = 30000
const RETRY_MS = 10000

// One tournament kept fresh without anyone touching the screen.
//
//   first load fails  -> error message, retry every 10s
//   after that        -> server-sent events, plus a poll every 30s and a
//                        refetch when the tab becomes visible again
//   a refetch fails   -> the last data stays; `reconnecting` is true
//
// Returns { t, error, reconnecting }.
export default function useLiveTournament(id) {
  const [t, setT] = useState(null)
  const [error, setError] = useState('')
  const [failing, setFailing] = useState(false)
  const alive = useRef(true)
  const seq = useRef({ sent: 0, applied: 0 })

  const load = useCallback(async () => {
    const n = ++seq.current.sent
    try {
      const data = await get(`/tournaments/${id}`)
      // Ignore an answer that is older than one already shown.
      if (!alive.current || n < seq.current.applied) return
      seq.current.applied = n
      setT(data)
      setError('')
      setFailing(false)
    } catch (err) {
      if (!alive.current) return
      setError(errorMessage(err))
      setFailing(true)
    }
  }, [id])

  useEffect(() => {
    alive.current = true
    const first = setTimeout(load, 0)
    return () => {
      clearTimeout(first)
      alive.current = false
    }
  }, [load])

  const loaded = t !== null
  useEffect(() => {
    const timer = setInterval(load, loaded ? POLL_MS : RETRY_MS)
    return () => clearInterval(timer)
  }, [load, loaded])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  const live = useTournamentEvents(id, t?.version ?? null, { onStale: load, onDeleted: load })

  return { t, error, reconnecting: failing || live === 'reconnecting' }
}
