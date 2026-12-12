import { useEffect, useRef, useState } from 'react'
import { API_URL } from '../api'

// Live updates for one tournament over server-sent events.
//
//   server: event: changed {tournament_id, version}   (also sent once on connect)
//           event: deleted {tournament_id, version: 0}
//
// Events are signals only. When a version newer than currentVersion arrives,
// onStale() is called and the caller refetches through the normal API. After the
// connection drops and comes back, onStale() is called too, in case events were
// missed. A write the page made itself already gave it the new version, so the
// event that follows it is equal and does not refetch.
//
// Returns 'live', 'reconnecting', or 'off' (no EventSource, or tournamentId missing).
export default function useTournamentEvents(tournamentId, currentVersion, { onStale, onDeleted }) {
  const [status, setStatus] = useState('off')
  const versionRef = useRef(currentVersion)
  const seenRef = useRef(0)
  const handlers = useRef({ onStale, onDeleted })

  useEffect(() => {
    handlers.current = { onStale, onDeleted }
    versionRef.current = currentVersion
    // The event can arrive before the first load finishes. Catch up once the
    // version we hold is known.
    if (currentVersion != null && seenRef.current > currentVersion) {
      seenRef.current = currentVersion // ask once, not on every render
      onStale()
    }
  })

  useEffect(() => {
    if (!tournamentId || typeof EventSource === 'undefined') return undefined
    seenRef.current = 0
    const source = new EventSource(`${API_URL}/tournaments/${tournamentId}/events`)
    let dropped = false

    const parse = (e) => {
      try {
        return JSON.parse(e.data)
      } catch {
        return null
      }
    }

    source.addEventListener('open', () => {
      setStatus('live')
      if (dropped) {
        dropped = false
        handlers.current.onStale()
      }
    })
    source.addEventListener('error', () => {
      // EventSource retries by itself unless the server refused the stream.
      dropped = true
      setStatus('reconnecting')
    })
    source.addEventListener('changed', (e) => {
      const data = parse(e)
      if (!data) return
      seenRef.current = Math.max(seenRef.current, data.version)
      const held = versionRef.current
      if (held != null && data.version > held) handlers.current.onStale()
    })
    source.addEventListener('deleted', () => {
      source.close()
      setStatus('off')
      handlers.current.onDeleted()
    })

    return () => {
      source.close()
      setStatus('off')
    }
  }, [tournamentId])

  return status
}
