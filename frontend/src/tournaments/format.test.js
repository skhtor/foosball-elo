import { describe, expect, it } from 'vitest'
import { formatLine, podiumPlaces, stageLine } from './format'

const mk = (id, stage, round, slot, a, b, extra = {}) => ({
  id, stage, round, slot, label: `m${id}`, entrant_a: a, entrant_b: b, winner: null, bye: false,
  game_id: null, score_a: null, score_b: null, score_recorded: false, ...extra,
})
const entrants = [1, 2, 3, 4].map((id) => ({ id, name: ['Ann', 'Ben', 'Cy', 'Dee'][id - 1] }))
const base = { game_type: 'singles', finished: false, stage: 'round_robin', third_place: false, entrants, matches: [], standings: [] }

describe('stageLine', () => {
  const rr = [
    mk(1, 'round_robin', 1, 0, 1, 2, { winner: 1 }),
    mk(2, 'round_robin', 1, 1, 3, 4),
    mk(3, 'round_robin', 2, 0, 1, null, { bye: true, winner: 1 }),
  ]
  it.each([
    ['round robin counts played non-bye matches', { ...base, format: 'round_robin', matches: rr }, 'Round robin · 1 of 2 matches played'],
    ['round robin then knockout, round robin stage', { ...base, format: 'round_robin_knockout', matches: rr }, 'Round robin · 1 of 2 matches played'],
    ['knockout semifinals', { ...base, format: 'knockout', stage: 'knockout', matches: [mk(1, 'knockout', 1, 0, 1, 4), mk(2, 'knockout', 1, 1, 2, 3), mk(3, 'knockout', 2, 0, null, null)] }, 'Knockout · Semifinals'],
    ['knockout final once semifinals are done', { ...base, format: 'knockout', stage: 'knockout', matches: [mk(1, 'knockout', 1, 0, 1, 4, { winner: 1 }), mk(2, 'knockout', 1, 1, 2, 3, { winner: 2 }), mk(3, 'knockout', 2, 0, 1, 2)] }, 'Knockout · Final'],
    ['knockout, only the 3rd place match left', { ...base, format: 'knockout', stage: 'knockout', third_place: true, matches: [mk(1, 'knockout', 1, 0, 1, 4, { winner: 1 }), mk(2, 'knockout', 1, 1, 2, 3, { winner: 2 }), mk(3, 'knockout', 2, 0, 1, 2, { winner: 1 }), mk(4, 'knockout', 2, 1, 4, 3)] }, 'Knockout · Match for 3rd place'],
    ['rotating rounds', { ...base, format: 'rotating_partners', stage: 'rotating', current_round: 3, rounds: 15 }, 'Round 3 of 15'],
    ['rotating before any draw', { ...base, format: 'rotating_partners', stage: 'rotating', current_round: 0, rounds: 5 }, 'Round 1 of 5'],
    ['rotating final', { ...base, format: 'rotating_partners', stage: 'knockout', matches: [mk(1, 'knockout', 1, 0, 1, 2)] }, 'Final'],
    ['finished knockout', { ...base, format: 'knockout', stage: 'knockout', finished: true }, 'Finished'],
    ['finished round robin', { ...base, format: 'round_robin', finished: true }, 'Finished'],
    ['finished rotating', { ...base, format: 'rotating_partners', stage: 'rotating', finished: true, rounds: 3 }, 'Finished'],
  ])('%s', (_name, t, want) => expect(stageLine(t)).toBe(want))
})

describe('formatLine', () => {
  it('writes game type and format once', () => {
    expect(formatLine({ game_type: 'doubles', format: 'round_robin_knockout' })).toBe('Doubles, round robin then knockout')
    expect(formatLine({ game_type: 'singles', format: 'knockout' })).toBe('Singles, knockout')
    expect(formatLine({ game_type: 'doubles', format: 'rotating_partners' })).toBe('Doubles, rotating partners')
    expect(formatLine({ game_type: 'doubles', format: 'rotating_partners', seeding: 'rating' })).toBe('Doubles, rotating partners')
    expect(formatLine({ game_type: 'doubles', format: 'rotating_partners', seeding: 'manual' })).toBe('Doubles, rotating partners · Seeded manually')
  })
})

describe('podiumPlaces', () => {
  const ko = (third, extra = {}) => ({
    ...base, format: 'knockout', stage: 'knockout', finished: true, third_place: third,
    champion_entrant_id: 1, champion_name: 'Ann', third_place_name: third ? 'Cy' : '',
    matches: [
      mk(1, 'knockout', 1, 0, 1, 4, { winner: 1 }),
      mk(2, 'knockout', 1, 1, 2, 3, { winner: 2 }),
      mk(3, 'knockout', 2, 0, 1, 2, { winner: 1, score_a: 10, score_b: 7, score_recorded: true }),
      ...(third ? [mk(4, 'knockout', 2, 1, 4, 3, { winner: 3, score_a: 4, score_b: 10, score_recorded: true })] : []),
    ],
    ...extra,
  })
  it('is empty until finished', () => expect(podiumPlaces({ ...ko(true), finished: false })).toEqual([]))
  it('knockout without a 3rd place match has two places', () => {
    expect(podiumPlaces(ko(false))).toEqual([{ place: 1, name: 'Ann', score: '10–7' }, { place: 2, name: 'Ben', score: '' }])
  })
  it('knockout with a 3rd place match adds third, with winner score first', () => {
    expect(podiumPlaces(ko(true)).map((p) => [p.place, p.name, p.score])).toEqual([[1, 'Ann', '10–7'], [2, 'Ben', ''], [3, 'Cy', '10–4']])
  })
  it('has no score when none was recorded', () => {
    const t = ko(false)
    t.matches[2] = { ...t.matches[2], score_recorded: false }
    expect(podiumPlaces(t)[0].score).toBe('')
  })
  it('does not list a 3rd place before that match is played', () => {
    const t = ko(true, { third_place_name: '' })
    t.matches[3] = { ...t.matches[3], winner: null }
    expect(podiumPlaces(t)).toHaveLength(2)
  })
  it('round robin uses the top 3 of the table', () => {
    const t = { ...base, format: 'round_robin', finished: true, standings: [1, 2, 3, 4].map((id, i) => ({ entrant_id: id, rank: i + 1 })) }
    expect(podiumPlaces(t).map((p) => [p.place, p.name])).toEqual([[1, 'Ann'], [2, 'Ben'], [3, 'Cy']])
  })
  it('rotating without a final uses player standings; two players give two places', () => {
    const t = { ...base, format: 'rotating_partners', stage: 'rotating', finished: true, player_standings: [{ rank: 1, name: 'Ann' }, { rank: 2, name: 'Ben' }] }
    expect(podiumPlaces(t).map((p) => p.name)).toEqual(['Ann', 'Ben'])
  })
  it('doubles shows the pair name as is', () => {
    const t = ko(false, { champion_name: 'Ann + Cy', entrants: [{ id: 1, name: 'Ann + Cy' }, { id: 2, name: 'Ben + Dee' }, { id: 3, name: 'x' }, { id: 4, name: 'y' }] })
    expect(podiumPlaces(t).map((p) => p.name)).toEqual(['Ann + Cy', 'Ben + Dee'])
  })
})
