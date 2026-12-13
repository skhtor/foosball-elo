import { useEffect, useState } from 'react'

// Game clock maths. The server sends each clock's elapsed playing time as of
// the detail's server_time. A running clock keeps going from there, measured
// against this device's clock shifted by the gap between the two
// (serverOffset), so every screen shows the same time.

// serverOffset is how far the server's clock is ahead of this device's.
export function serverOffset(t, receivedAt = Date.now()) {
  const server = Date.parse(t?.server_time)
  return Number.isNaN(server) ? 0 : server - receivedAt
}

// elapsedMs is the playing time now, pauses left out.
export function elapsedMs(clock, serverTime, offset, deviceNow = Date.now()) {
  if (!clock) return 0
  if (!clock.running) return clock.elapsed_ms
  const since = deviceNow + offset - Date.parse(serverTime)
  return clock.elapsed_ms + Math.max(0, since)
}

// remainingMs is time left before the limit; negative once time is up.
export const remainingMs = (minutes, elapsed) => minutes * 60_000 - elapsed

// "4:05" for time left, "+0:12" for time over.
export function formatClock(ms) {
  const over = ms < 0
  // Round up while counting down, so 0:00 shows only when time is up.
  const total = over ? Math.floor(-ms / 1000) : Math.ceil(ms / 1000)
  const text = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
  return over ? `+${text}` : text
}

// useNow re-renders every quarter second while active, so running clocks tick.
export function useNow(active) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [active])
  return now
}

// --- alerts ---

let audio = null

// Phones only allow sound after a tap on the page. Call this from a click
// (Start, Resume) so later beeps can play.
export function unlockSound() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    audio = audio || new Ctx()
    if (audio.state === 'suspended') audio.resume()
  } catch {
    audio = null
  }
}

// beep plays count short tones and vibrates where supported.
export function beep(count = 1) {
  try {
    navigator.vibrate?.(Array.from({ length: count * 2 - 1 }, (_, i) => (i % 2 === 0 ? 200 : 120)))
  } catch {
    // vibration is optional
  }
  if (!audio || audio.state !== 'running') return
  for (let i = 0; i < count; i++) {
    const start = audio.currentTime + i * 0.3
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.frequency.value = 880
    gain.gain.setValueAtTime(0.3, start)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2)
    osc.connect(gain).connect(audio.destination)
    osc.start(start)
    osc.stop(start + 0.22)
  }
}
