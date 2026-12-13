import { describe, expect, it } from 'vitest'
import { elapsedMs, formatClock, remainingMs, serverOffset } from './clock'

describe('game clock maths', () => {
  const serverTime = '2026-12-13T20:00:00.000Z'
  const at = Date.parse(serverTime)

  it('measures how far the server clock is ahead', () => {
    expect(serverOffset({ server_time: serverTime }, at - 2000)).toBe(2000)
    expect(serverOffset({}, at)).toBe(0)
  })

  it('keeps a running clock going from the server reading', () => {
    const clock = { running: true, elapsed_ms: 60_000 }
    // This device is 2s behind the server; 5s of server time pass.
    expect(elapsedMs(clock, serverTime, 2000, at - 2000 + 5000)).toBe(65_000)
    expect(elapsedMs(clock, serverTime, 0, at - 500)).toBe(60_000) // never runs backwards
  })

  it('holds a paused clock still', () => {
    expect(elapsedMs({ running: false, elapsed_ms: 42_000 }, serverTime, 0, at + 99_000)).toBe(42_000)
    expect(elapsedMs(null, serverTime, 0, at)).toBe(0)
  })

  it('formats time left and time over', () => {
    expect(formatClock(remainingMs(5, 0))).toBe('5:00')
    expect(formatClock(remainingMs(5, 60_000))).toBe('4:00')
    expect(formatClock(59_001)).toBe('1:00') // rounds up while counting down
    expect(formatClock(500)).toBe('0:01')
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(-12_400)).toBe('+0:12')
    expect(formatClock(-61_000)).toBe('+1:01')
  })
})
