import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TournamentPage from './TournamentPage'

// Header, Manage disclosure, empty standings, rank column and the result podium.

const NAMES = ['Ann', 'Ben', 'Cy', 'Dee']
const single = NAMES.map((name, i) => ({ id: i + 1, seed: i + 1, name, players: [{ id: 101 + i, name }] }))
const pairs = ['Ann + Cy', 'Ben + Dee', 'Eve + Fay', 'Gus + Hal'].map((name, i) => ({ id: i + 1, seed: i + 1, name, players: [] }))

const mk = (id, round, slot, label, a, b, extra = {}) => ({
  id, stage: 'knockout', round, slot, label, entrant_a: a, entrant_b: b, winner: null, bye: false,
  game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null, ...extra,
})

function base(extra = {}) {
  return {
    id: 7, name: 'Cup', game_type: 'singles', format: 'knockout', advance_count: null, stage: 'knockout', version: 1,
    created_at: '2026-12-13T00:00:00Z', entrant_count: 4, finished: false, champion_entrant_id: null, champion_name: '',
    third_place: false, third_place_entrant_id: null, third_place_name: '', archived_at: null,
    entrants: single, matches: [], standings: [], next_match_ids: [], sits_out: [], knockout_preview: null,
    ...extra,
  }
}

function koFinished({ third = false, score = true, entrants = single } = {}) {
  const [a, b, c, d] = entrants
  return base({
    entrants, finished: true, third_place: third, champion_entrant_id: a.id, champion_name: a.name,
    third_place_entrant_id: third ? c.id : null, third_place_name: third ? c.name : '',
    matches: [
      mk(11, 1, 0, 'Semifinal 1', a.id, d.id, { winner: a.id }),
      mk(12, 1, 1, 'Semifinal 2', b.id, c.id, { winner: b.id }),
      mk(13, 2, 0, 'Final', a.id, b.id, { winner: a.id, score_a: 10, score_b: 7, score_recorded: score }),
      ...(third ? [mk(14, 2, 1, 'Match for 3rd place', d.id, c.id, { winner: c.id, score_a: 3, score_b: 10, score_recorded: score })] : []),
    ],
  })
}

const row = (id, rank, played, extra = {}) => ({
  entrant_id: id, rank, played, wins: 0, losses: 0, score_for: 0, score_against: 0, score_difference: 0, unscored: 0, tiebreak: '', qualifies: false, ...extra,
})

function rrStart(played = 0) {
  return base({
    format: 'round_robin_knockout', stage: 'round_robin', advance_count: 2,
    matches: [
      mk(21, 1, 0, 'Round 1, match 1', 1, 2, { stage: 'round_robin', winner: played ? 1 : null }),
      mk(22, 1, 1, 'Round 1, match 2', 3, 4, { stage: 'round_robin' }),
    ],
    next_match_ids: played ? [22] : [21, 22],
    standings: [1, 2, 3, 4].map((id, i) => row(id, i + 1, played && id < 3 ? 1 : 0, played && id === 1 ? { wins: 1 } : {})),
  })
}

const P = NAMES.map((name, i) => ({ id: 101 + i, name }))
function rotating(extra = {}, played = 0) {
  return base({
    game_type: 'doubles', format: 'rotating_partners', stage: 'rotating', rounds: 3, current_round: 1,
    entrants: [], players: P.map((p, i) => ({ ...p, seed: i + 1 })), rotating_matches: [], rotating_sits_out: [],
    next_rotating_match_ids: [],
    player_standings: P.map((p, i) => ({
      player_id: p.id, name: p.name, rank: i + 1, played, sat_out: 0, wins: played && i < 2 ? 1 : 0, losses: played && i > 1 ? 1 : 0,
      points: played ? 10 - i : 0, points_against: 0, point_difference: 0, tiebreak: '', qualifies: false,
    })),
    ...extra,
  })
}

class MockEventSource {
  static instances = []
  constructor() {
    this.listeners = {}
    MockEventSource.instances.push(this)
  }
  addEventListener(type, fn) {
    ;(this.listeners[type] ||= []).push(fn)
  }
  close() {}
  emit(type, data) {
    for (const fn of this.listeners[type] || []) fn(data === undefined ? {} : { data: JSON.stringify(data) })
  }
}

let current
let fetchMock
const ok = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  MockEventSource.instances = []
  vi.stubGlobal('EventSource', MockEventSource)
  localStorage.setItem('foosball_write_token', 'tok')
  fetchMock = vi.fn(async (url, init = {}) => {
    const method = init.method || 'GET'
    if (method === 'GET' && url.endsWith('/tournaments/7')) return ok(current)
    if (method === 'POST' && url.endsWith('/archive')) return ok({ ...current, archived_at: '2026-12-13T03:00:00Z' })
    return new Response(JSON.stringify({ error: 'no mock' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function show(t, readOnly = false) {
  current = t
  render(
    <MemoryRouter initialEntries={['/tournaments/7']}>
      <Routes>
        <Route path="/tournaments/:tournamentId" element={<TournamentPage readOnly={readOnly} />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { name: 'Cup' })
}

describe('header', () => {
  it('shows the stage line and a single format line', async () => {
    await show(rrStart(1))
    expect(document.querySelector('.stage-line').textContent).toBe('Round robin · 1 of 2 matches played')
    expect(screen.getByText('Singles, round robin then knockout')).toBeTruthy()
    expect(document.body.textContent).not.toContain('Round robin, then knockout ·')
  })

  it('shows Live next to the stage line while unfinished', async () => {
    await show(rrStart())
    act(() => MockEventSource.instances[0].emit('open'))
    const live = screen.getByText('Live')
    expect(live.closest('[aria-live]')).toBeTruthy()
    expect(document.querySelector('.stage-row').contains(live)).toBe(true)
  })

  it('hides Live and Reconnecting once finished', async () => {
    await show(koFinished())
    expect(document.querySelector('.stage-line').textContent).toBe('Finished')
    act(() => MockEventSource.instances[0].emit('open'))
    expect(screen.queryByText('Live')).toBeNull()
    act(() => MockEventSource.instances[0].emit('error'))
    expect(screen.queryByText('Reconnecting...')).toBeNull()
  })

  it('does not repeat the champion in the header', async () => {
    await show(koFinished())
    expect(document.querySelector('.tournament-header').textContent).not.toContain('Ann')
  })
})

describe('Manage tournament', () => {
  const summary = () => screen.getByRole('button', { name: 'Manage tournament' })

  it('is closed for a live tournament and its buttons are not reachable', async () => {
    await show(rrStart())
    expect(summary().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: 'Archive tournament' })).toBeNull()
    expect(document.getElementById(summary().getAttribute('aria-controls')).hidden).toBe(true)
    await userEvent.click(summary())
    expect(summary().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: 'Archive tournament' })).toBeTruthy()
  })

  it('is open when finished, and Archive and Delete still work', async () => {
    await show(koFinished())
    expect(summary().getAttribute('aria-expanded')).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: 'Archive tournament' }))
    expect(fetchMock.mock.calls.some(([u, i]) => i?.method === 'POST' && u.endsWith('/archive'))).toBe(true)
    expect((await screen.findByRole('note')).textContent).toContain('Archived.')
    await userEvent.click(screen.getByRole('button', { name: 'Delete tournament' }))
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
  })

  it('is open for an archived tournament', async () => {
    await show({ ...rrStart(), archived_at: '2026-12-13T03:00:00Z' })
    expect(summary().getAttribute('aria-expanded')).toBe('true')
    expect(screen.queryByRole('button', { name: 'Archive tournament' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Delete tournament' })).toBeTruthy()
  })

  it('opens when the tournament becomes finished, unless the user chose', async () => {
    await show(rrStart())
    expect(summary().getAttribute('aria-expanded')).toBe('false')
    current = { ...koFinished(), version: 2 }
    await act(async () => MockEventSource.instances[0].emit('changed', { tournament_id: 7, version: 2 }))
    expect(await screen.findByRole('region', { name: 'Result' })).toBeTruthy()
    expect(summary().getAttribute('aria-expanded')).toBe('true')
  })
})

describe('standings before any result', () => {
  it('lists teams without ranks or a cut line, then shows the table after the first result', async () => {
    await show(rrStart())
    expect(screen.queryByRole('table')).toBeNull()
    expect(document.querySelector('.cut-line')).toBeNull()
    const list = screen.getByRole('list', { name: 'Teams' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(NAMES)
    expect(screen.getByText('Rankings start after the first match. Top 2 go through to the knockout.')).toBeTruthy()

    current = { ...rrStart(1), version: 2 }
    await act(async () => MockEventSource.instances[0].emit('changed', { tournament_id: 7, version: 2 }))
    expect(await screen.findByRole('table')).toBeTruthy()
    expect(screen.queryByText(/Rankings start after/)).toBeNull()
  })

  it('has no advance count for a plain round robin', async () => {
    await show({ ...rrStart(), format: 'round_robin', advance_count: null })
    expect(screen.getByText('Rankings start after the first match.')).toBeTruthy()
  })

  it('is the same on the spectator view', async () => {
    await show(rrStart(), true)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('list', { name: 'Teams' })).toBeTruthy()
  })

  it('lists rotating players, then the table after the first round', async () => {
    await show(rotating())
    expect(screen.queryByRole('table')).toBeNull()
    const list = screen.getByRole('list', { name: 'Players' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(NAMES)
    expect(screen.getByText('Rankings start after the first round. Points are goals scored by your team.')).toBeTruthy()

    current = { ...rotating({ version: 2 }, 1) }
    await act(async () => MockEventSource.instances[0].emit('changed', { tournament_id: 7, version: 2 }))
    expect(await screen.findByRole('table')).toBeTruthy()
    expect(screen.queryByText(/Rankings start after/)).toBeNull()
  })
})

describe('rank column', () => {
  const check = () => {
    const table = screen.getByRole('table')
    const head = within(table).getByRole('columnheader', { name: '#' })
    const cells = [...table.querySelectorAll('tbody td.rank')]
    expect(cells).toHaveLength(4)
    expect(head.className).toBe('rank')
    for (const c of cells) {
      expect(c.classList.contains('num')).toBe(false)
      expect(c.className).toBe(head.className)
    }
  }
  it('aligns header and cells in the team table', async () => {
    await show(rrStart(1))
    check()
  })
  it('aligns header and cells in the player table', async () => {
    await show(rotating({}, 1))
    check()
  })
})

describe('result podium', () => {
  const items = () => [...screen.getByRole('region', { name: 'Result' }).querySelectorAll('li')].map((li) => li.textContent)

  it('knockout without a 3rd place match shows two places and the final score', async () => {
    await show(koFinished())
    expect(items()).toEqual(['1stAnn10–7', '2ndBen'])
  })

  it('knockout with a 3rd place match shows three places and both scores', async () => {
    await show(koFinished({ third: true }))
    expect(items()).toEqual(['1stAnn10–7', '2ndBen', '3rdCy10–3'])
  })

  it('shows no score when none was recorded', async () => {
    await show(koFinished({ third: true, score: false }))
    expect(items()).toEqual(['1stAnn', '2ndBen', '3rdCy'])
  })

  it('shows pairs as "A + B" for doubles', async () => {
    await show({ ...koFinished({ entrants: pairs }), game_type: 'doubles' })
    expect(items()).toEqual(['1stAnn + Cy10–7', '2ndBen + Dee'])
  })

  it('round robin uses the top three of the table', async () => {
    await show(base({
      format: 'round_robin', stage: 'round_robin', finished: true, champion_entrant_id: 1, champion_name: 'Ann',
      standings: [1, 2, 3, 4].map((id, i) => row(id, i + 1, 3)),
    }))
    expect(items()).toEqual(['1stAnn', '2ndBen', '3rdCy'])
  })

  it('rotating without a final uses the player table', async () => {
    await show(rotating({ finished: true, champion_name: 'Ann', champion_player_id: 101 }, 3))
    expect(items()).toEqual(['1stAnn', '2ndBen', '3rdCy'])
  })

  it('never draws an empty third slot', async () => {
    await show(koFinished())
    expect(screen.getByRole('region', { name: 'Result' }).textContent).not.toContain('3rd')
  })
})
