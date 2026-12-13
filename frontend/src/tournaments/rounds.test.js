import { describe, expect, it } from 'vitest'
import { fairCycle, fairRoundOptions, finalGames, gamesNote, sitOutNote, sitOutPlan, suggestedRounds } from './rounds'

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

describe('games count', () => {
  it('counts round games, final games and games per player', () => {
    expect(gamesNote(9, 9)).toBe('18 games: 2 tables × 9 rounds. Everyone plays 8.')
    expect(gamesNote(9, 8)).toBe('16 games: 2 tables × 8 rounds. Everyone plays 7 or 8.')
    expect(gamesNote(5, 5)).toBe('5 games: 5 rounds of 1 game. Everyone plays 4.')
    expect(gamesNote(4, 1)).toBe('1 game: 1 round of 1 game. Everyone plays 1.')
    expect(gamesNote(8, 7, 4)).toBe('15 games: 2 tables × 7 rounds, plus 1 game in the final. Everyone plays 7 before the final.')
    expect(gamesNote(16, 8, 16)).toBe('39 games: 4 tables × 8 rounds, plus 7 games in the final. Everyone plays 8 before the final.')
    expect(gamesNote(3, 5)).toBe('')
    expect(gamesNote(8, 0)).toBe('')
  })

  it('has one game fewer than teams in the final', () => {
    expect([0, 4, 8, 16].map(finalGames)).toEqual([0, 1, 3, 7])
  })

  it('matches a simulation of who plays', () => {
    for (let n = 4; n <= 30; n++) {
      for (let r = 1; r <= 15; r++) {
        const played = simulate(n, r).map((sat) => r - sat)
        const lo = Math.min(...played)
        const hi = Math.max(...played)
        const each = lo === hi ? `${hi}` : `${lo} or ${hi}`
        expect(gamesNote(n, r)).toBe(gamesNote(n, r).replace(/Everyone plays .*$/, `Everyone plays ${each}.`))
        expect(played.reduce((a, b) => a + b, 0)).toBe(Math.floor(n / 4) * r * 4)
      }
    }
  })
})
