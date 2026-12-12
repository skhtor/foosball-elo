import { describe, expect, it } from 'vitest'
import { suggestBalancedTeams, teamAverage } from './teams'

const mk = (ratings) => ratings.map((rating, i) => ({ id: i + 1, rating }))
const sums = (pairs, items) => {
  const r = Object.fromEntries(items.map((x) => [x.id, x.rating]))
  return pairs.map(([a, b]) => r[a] + r[b])
}

describe('suggestBalancedTeams', () => {
  it('pairs highest with lowest for an even count', () => {
    const items = mk([1000, 1100, 1200, 1300, 1400, 1500])
    const { pairs, leftOut } = suggestBalancedTeams(items)
    expect(leftOut).toBeNull()
    expect(pairs).toEqual([[6, 1], [5, 2], [4, 3]])
    expect(new Set(sums(pairs, items)).size).toBe(1)
  })

  it('leaves out the median player for an odd count', () => {
    const items = mk([1500, 1000, 1200, 1400, 1100]) // sorted: 1000,1100,1200,1400,1500
    const { pairs, leftOut } = suggestBalancedTeams(items)
    expect(leftOut).toBe(3) // 1200
    expect(pairs).toEqual([[1, 2], [4, 5]])
  })

  it('uses every id exactly once, minus the one left out', () => {
    for (const n of [0, 1, 2, 3, 4, 7, 8, 11]) {
      const items = mk(Array.from({ length: n }, (_, i) => 1000 + ((i * 37) % 11) * 20))
      const { pairs, leftOut } = suggestBalancedTeams(items)
      const used = [...pairs.flat(), ...(leftOut === null ? [] : [leftOut])].sort((a, b) => a - b)
      expect(used).toEqual(items.map((x) => x.id))
      expect(leftOut === null).toBe(n % 2 === 0)
    }
  })

  it('is deterministic with tied ratings', () => {
    const items = mk([1500, 1500, 1500, 1500])
    expect(suggestBalancedTeams(items).pairs).toEqual([[4, 1], [3, 2]])
    expect(suggestBalancedTeams([...items].reverse()).pairs).toEqual([[4, 1], [3, 2]])
  })

  it('does not change an already balanced input', () => {
    const items = mk([1000, 1200, 1300, 1500]) // 1000+1500 and 1200+1300 are both 2500 as pairs of extremes
    const { pairs } = suggestBalancedTeams(items)
    expect(sums(pairs, items)).toEqual([2500, 2500])
  })

  it('gives a smaller spread than adjacent pairing', () => {
    const items = mk([1000, 1100, 1400, 1500])
    const s = sums(suggestBalancedTeams(items).pairs, items)
    expect(Math.max(...s) - Math.min(...s)).toBe(0)
  })

  it('does not mutate its input', () => {
    const items = mk([1300, 1000])
    suggestBalancedTeams(items)
    expect(items.map((x) => x.id)).toEqual([1, 2])
  })
})

describe('teamAverage', () => {
  it('rounds the mean rating', () => {
    expect(teamAverage([1, 2], { 1: 1000, 2: 1101 })).toBe(1051)
  })
})
