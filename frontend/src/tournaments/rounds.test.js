import { describe, expect, it } from 'vitest'
import { fairCycle, fairRoundOptions, sitOutNote, sitOutPlan, suggestedRounds } from './rounds'

// Simulates the server's draw (fewest sit-outs first) to check the maths.
function simulate(players, rounds) {
  const count = Array(players).fill(0)
  const per = players % 4
  for (let r = 0; r < rounds; r++) {
    const order = [...count.keys()].sort((a, b) => count[a] - count[b])
    for (const p of order.slice(0, per)) count[p]++
  }
  return count
}

describe('fair rounds', () => {
  it('suggests the shortest fair cycle', () => {
    const want = { 5: 5, 6: 3, 7: 7, 9: 9, 10: 5, 11: 11, 13: 13, 14: 7, 15: 5, 18: 9, 22: 11, 26: 13 }
    for (const [n, r] of Object.entries(want)) expect([Number(n), suggestedRounds(Number(n))]).toEqual([Number(n), r])
  })

  it('is exactly even after every suggested or listed fair count', () => {
    for (let n = 5; n <= 40; n++) {
      for (const r of [suggestedRounds(n), ...fairRoundOptions(n)]) {
        const c = simulate(n, r)
        const even = Math.max(...c) === Math.min(...c)
        if (fairCycle(n) && fairCycle(n) <= 15) expect([n, r, even]).toEqual([n, r, true])
        expect(sitOutPlan(n, r).extra).toBe(c.filter((x) => x > Math.min(...c)).length)
      }
    }
  })

  it('picks the most even count up to 15 when a fair cycle is too long', () => {
    // 17 players, 1 out a round: 15 rounds leaves 15 sat out once, 2 never.
    expect(fairCycle(17)).toBe(17)
    expect(suggestedRounds(17)).toBe(15)
    // 19 players, 3 out a round: 13 rounds = 39 sit-outs = everyone twice, 1 three times.
    expect(suggestedRounds(19)).toBe(13)
    expect(sitOutPlan(19, 13).extra).toBe(1)
    const uneven = (n, r) => Math.min(sitOutPlan(n, r).extra, n - sitOutPlan(n, r).extra)
    for (let n = 16; n <= 64; n++) {
      const s = suggestedRounds(n)
      expect(s).toBeGreaterThanOrEqual(fairCycle(n) > 15 ? 8 : 1)
      for (let r = 8; r <= 15; r++) expect(uneven(n, r)).toBeGreaterThanOrEqual(uneven(n, s))
    }
  })

  it('keeps a normal length when nobody sits out', () => {
    expect(suggestedRounds(4)).toBe(3)
    expect(suggestedRounds(8)).toBe(7)
    expect(suggestedRounds(12)).toBe(8)
    expect(fairRoundOptions(12)).toEqual([])
  })

  it('explains the split', () => {
    expect(sitOutNote(9, 9)).toBe('Fair: everyone sits out once.')
    expect(sitOutNote(10, 10)).toBe('Fair: everyone sits out twice.')
    expect(sitOutNote(9, 8)).toBe('Uneven: 8 players sit out once more than the rest. For an even split, play 9 rounds.')
    expect(sitOutNote(6, 4)).toBe('Uneven: 2 players sit out once more than the rest. For an even split, play 3 or 6 or 9 or 12 or 15 rounds.')
    expect(sitOutNote(17, 15)).toMatch(/needs 17 rounds, more than the 15 allowed, so this is as even as it gets/)
    expect(sitOutNote(17, 4)).toMatch(/15 rounds is as even as it gets/)
    expect(sitOutNote(8, 5)).toBe('Nobody sits out.')
    expect(sitOutNote(3, 5)).toBe('')
  })
})
