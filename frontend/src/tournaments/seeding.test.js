import { describe, expect, it } from 'vitest'
import { defaultOrder, mergeOrder, movedTag, moveSeed, roundOneNote, sameOrder } from './seeding'

const ratings = { 1: 1500, 2: 1600, 3: 1500, 4: 1700, 5: 1400 }

describe('defaultOrder', () => {
  it('sorts by rating, highest first, and keeps selection order for ties', () => {
    expect(defaultOrder([1, 2, 3, 4, 5], ratings)).toEqual([4, 2, 1, 3, 5])
    expect(defaultOrder([3, 1, 2], ratings)).toEqual([2, 3, 1])
  })
  it('treats a missing rating as 0', () => {
    expect(defaultOrder([9, 5], ratings)).toEqual([5, 9])
  })
})

describe('mergeOrder', () => {
  it('is the rating order when nothing was ordered yet', () => {
    expect(mergeOrder([], [1, 2, 3, 4], ratings)).toEqual([4, 2, 1, 3])
  })
  it('keeps the relative order of players who stay and drops removed ones', () => {
    expect(mergeOrder([5, 1, 4, 2], [1, 2, 4], ratings)).toEqual([1, 4, 2])
  })
  it('puts new players after the ordered ones, in rating order', () => {
    expect(mergeOrder([5, 1], [1, 5, 3, 4, 2], ratings)).toEqual([5, 1, 4, 2, 3])
  })
})

describe('moveSeed', () => {
  it('swaps with the neighbour', () => {
    expect(moveSeed([1, 2, 3], 2, -1)).toEqual([2, 1, 3])
    expect(moveSeed([1, 2, 3], 2, 1)).toEqual([1, 3, 2])
  })
  it('does nothing at the ends', () => {
    const order = [1, 2, 3]
    expect(moveSeed(order, 1, -1)).toBe(order)
    expect(moveSeed(order, 3, 1)).toBe(order)
  })
})

describe('sameOrder', () => {
  it('compares position by position', () => {
    expect(sameOrder([1, 2], [1, 2])).toBe(true)
    expect(sameOrder([1, 2], [2, 1])).toBe(false)
    expect(sameOrder([1], [1, 2])).toBe(false)
  })
})

describe('movedTag', () => {
  const selected = [1, 2, 3, 4, 5] // rating order 4, 2, 1, 3, 5
  it('is empty at the rating rank', () => {
    expect(movedTag([4, 2, 1, 3, 5], selected, ratings, 2)).toBe('')
  })
  it('says how far up or down a player moved', () => {
    const order = [5, 4, 2, 1, 3]
    expect(movedTag(order, selected, ratings, 5)).toBe('moved up 4')
    expect(movedTag(order, selected, ratings, 4)).toBe('moved down 1')
    expect(movedTag(order, selected, ratings, 3)).toBe('moved down 1')
  })
})

describe('roundOneNote', () => {
  it('is empty below one table', () => {
    expect(roundOneNote(3)).toBe('')
  })
  it('describes blocks of 4 for 8 players', () => {
    expect(roundOneNote(8)).toBe('Round 1 pairs seeds in blocks of 4: 1+4 v 2+3, 5+8 v 6+7.')
  })
  it('names who sits out for an uneven count', () => {
    expect(roundOneNote(9)).toBe('Round 1 pairs seeds in blocks of 4: 1+4 v 2+3, 5+8 v 6+7. Seed 9 sits out round 1.')
    expect(roundOneNote(10)).toContain('Seeds 9 and 10 sit out round 1.')
    expect(roundOneNote(11)).toContain('Seeds 9, 10 and 11 sit out round 1.')
  })
  it('shortens long lists', () => {
    expect(roundOneNote(24)).toBe('Round 1 pairs seeds in blocks of 4: 1+4 v 2+3, 5+8 v 6+7, 9+12 v 10+11, 13+16 v 14+15 and so on.')
  })
})
