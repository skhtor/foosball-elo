import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TvView from './TvView'
import { SPLIT_ABOVE, boardLines, halves, pickTournament } from './tv'

// ---------- fixtures ----------

const entrants = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, seed: i + 1, name: `Team ${i + 1}`, players: [{ id: 100 + i, name: `Team ${i + 1}` }] }))

const match = (id, stage, round, slot, label, a, b, result) => ({
  id, stage, round, slot, label, entrant_a: a, entrant_b: b,
  winner: result ? a : null, bye: false, game_id: result ? id : null,
  score_a: result ? result[0] : null, score_b: result ? result[1] : null, score_recorded: Boolean(result), played_at: null,
})

function base(id, extra = {}) {
  return {
    id, name: `Cup ${id}`, game_type: 'singles', format: 'knockout', advance_count: null,
    stage: 'knockout', version: 1, created_at: `2026-12-${String(10 + id).padStart(2, '0')}T00:00:00Z`, archived_at: null,
    entrant_count: 4, finished: false, champion_entrant_id: null, champion_name: '',
    entrants: entrants(4), matches: [], standings: [], next_match_ids: [], sits_out: [], knockout_preview: null,
    ...extra,
  }
}

const knockout = (id = 1, extra = {}) =>
  base(id, {
    matches: [
      match(11, 'knockout', 1, 0, 'Semifinal 1', 1, 4),
      match(12, 'knockout', 1, 1, 'Semifinal 2', 2, 3),
      match(13, 'knockout', 2, 0, 'Final', null, null),
    ],
    next_match_ids: [11, 12],
    ...extra,
  })

const row = (id, rank, played, wins, extra = {}) => ({
  entrant_id: id, rank, played, wins, losses: played - wins, score_for: 10 * wins, score_against: 4 * wins,
  score_difference: 6 * wins, unscored: 0, tiebreak: '', qualifies: false, ...extra,
})

const roundRobin = (id = 2, extra = {}) =>
  base(id, {
    format: 'round_robin', stage: 'round_robin', name: 'League',
    matches: [
      match(21, 'round_robin', 1, 0, 'Round 1, match 1', 1, 2),
      match(22, 'round_robin', 1, 1, 'Round 1, match 2', 3, 4),
      match(23, 'round_robin', 2, 0, 'Round 2, match 1', 1, 3),
      match(24, 'round_robin', 2, 1, 'Round 2, match 2', 2, 4),
    ],
    next_match_ids: [21, 22, 23, 24],
    standings: [1, 2, 3, 4].map((e, i) => row(e, i + 1, 0, 0)),
    ...extra,
  })

const P = ['Ann', 'Ben', 'Cy', 'Dee', 'Eve'].map((name, i) => ({ id: 201 + i, name }))
const pl = (...i) => i.map((n) => P[n])
const game = (id, court, a, b, result) => ({
  id, round: 1, court, label: `Round 1, table ${court + 1}`, team_a: pl(...a), team_b: pl(...b),
  game_id: result ? id + 1000 : null, score_a: result ? result[0] : null, score_b: result ? result[1] : null, played_at: null,
})
const pstanding = (i, rank, played) => ({
  player_id: P[i].id, name: P[i].name, rank, played, sat_out: 0, wins: 0, losses: 0, points: 0, points_against: 0,
  point_difference: 0, tiebreak: '', qualifies: false,
})
const rotating = (id = 3, extra = {}) =>
  base(id, {
    format: 'rotating_partners', stage: 'rotating', name: 'Mexicano', game_type: 'doubles', rounds: 3, current_round: 1,
    entrants: [], players: P.map((p, i) => ({ ...p, seed: i + 1 })),
    rotating_matches: [game(1, 0, [0, 3], [1, 2], [6, 4]), game(2, 1, [0, 1], [2, 3])],
    rotating_sits_out: [{ round: 1, player_ids: [P[4].id] }],
    player_standings: P.map((_, i) => pstanding(i, i + 1, 0)),
    ...extra,
  })

class MockEventSource {
  static instances = []
  constructor(url) {
    this.url = url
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

let list
let details // id -> body, or 'fail'
let fetchMock

beforeEach(() => {
  MockEventSource.instances = []
  vi.stubGlobal('EventSource', MockEventSource)
  list = []
  details = {}
  fetchMock = vi.fn(async (url) => {
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    if (url.endsWith('/tournaments')) return list === 'fail' ? json(500, { error: 'Server error' }) : json(200, list)
    const m = /\/tournaments\/(\d+)$/.exec(url)
    if (m && details[m[1]] && details[m[1]] !== 'fail') return json(200, details[m[1]])
    if (m && details[m[1]] === 'fail') return json(500, { error: 'Server error' })
    return json(404, { error: 'no mock' })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const detailGets = (id) => fetchMock.mock.calls.filter(([url]) => url.endsWith(`/tournaments/${id}`)).length
const listGets = () => fetchMock.mock.calls.filter(([url]) => url.endsWith('/tournaments')).length

function renderTv(path = '/tv') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/tv" element={<TvView />} />
        <Route path="/tv/:tournamentId" element={<TvView />} />
      </Routes>
    </MemoryRouter>,
  )
}

const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

// ---------- tests ----------

describe('pickTournament', () => {
  const t = (id, created_at, extra = {}) => ({ id, created_at, finished: false, archived_at: null, ...extra })
  it('prefers the newest running one, ignoring archived', () => {
    const picked = pickTournament([
      t(1, '2026-12-01T00:00:00Z'),
      t(2, '2026-12-05T00:00:00Z', { archived_at: '2026-12-06T00:00:00Z' }),
      t(3, '2026-12-03T00:00:00Z'),
      t(4, '2026-12-09T00:00:00Z', { finished: true }),
    ])
    expect(picked.id).toBe(3)
  })
  it('falls back to the newest non-archived finished one', () => {
    const picked = pickTournament([
      t(1, '2026-12-01T00:00:00Z', { finished: true }),
      t(2, '2026-12-05T00:00:00Z', { finished: true, archived_at: 'x' }),
      t(3, '2026-12-03T00:00:00Z', { finished: true }),
    ])
    expect(picked.id).toBe(3)
  })
  it('returns null for nothing', () => {
    expect(pickTournament([])).toBeNull()
    expect(pickTournament([t(1, '2026-12-01T00:00:00Z', { archived_at: 'x' })])).toBeNull()
  })
})

describe('leaderboard sizing', () => {
  const rows = (n, played = 1) => Array.from({ length: n }, (_, i) => ({ entrant_id: i + 1, played }))

  it('splits tables of more than 8 rows into two halves, first half the longer', () => {
    expect(SPLIT_ABOVE).toBe(8)
    const [a, b] = halves(rows(9))
    expect([a.length, b.length]).toEqual([5, 4])
  })

  it('counts the lines of the tallest column plus header and note', () => {
    expect(boardLines(rows(6))).toBe(9) // not split
    expect(boardLines(rows(8))).toBe(11) // at the limit, not split
    expect(boardLines(rows(12))).toBe(9) // two columns of 6
    expect(boardLines(rows(24))).toBe(15) // two columns of 12
    expect(boardLines(rows(12, 0))).toBe(15) // nobody has played: one list
    expect(boardLines(undefined)).toBe(3)
  })
})

describe('TV view: choosing a tournament', () => {
  it('follows the newest unfinished, non-archived tournament', async () => {
    list = [
      base(1, { finished: true }),
      base(2),
      base(5, { archived_at: '2026-12-20T00:00:00Z' }),
      base(4),
    ]
    details = { 4: knockout(4) }
    renderTv('/tv')
    expect(await screen.findByRole('heading', { level: 1, name: 'Cup 4' })).toBeTruthy()
    expect(detailGets(4)).toBeGreaterThan(0)
    expect(detailGets(5)).toBe(0)
    expect(detailGets(2)).toBe(0)
    await waitFor(() => expect(document.title).toBe('Cup 4 live'))
  })

  it('moves to a newly created tournament on the next 30 second check', async () => {
    vi.useFakeTimers()
    list = [base(1)]
    details = { 1: knockout(1), 6: knockout(6, { name: 'Brand new' }) }
    renderTv('/tv')
    await settle(10)
    await settle(10)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Cup 1')
    list = [base(1), base(6)]
    await settle(30000)
    await settle(10)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Brand new')
  })

  it('stays on a pinned tournament and never reads the list', async () => {
    list = [base(9)]
    details = { 3: knockout(3, { name: 'Pinned' }), 9: knockout(9) }
    renderTv('/tv/3')
    expect(await screen.findByRole('heading', { level: 1, name: 'Pinned' })).toBeTruthy()
    expect(listGets()).toBe(0)
    expect(detailGets(9)).toBe(0)
  })

  it('says so when there are no tournaments', async () => {
    list = []
    renderTv('/tv')
    expect(await screen.findByText('No tournament yet.')).toBeTruthy()
  })

  it('shows a calm loading line, then the message and a retry when the first load fails', async () => {
    vi.useFakeTimers()
    details = { 3: 'fail' }
    renderTv('/tv/3')
    expect(screen.getByText('Loading tournament')).toBeTruthy()
    await settle(10)
    expect(screen.getByText('Server error')).toBeTruthy()
    const before = detailGets(3)
    details = { 3: knockout(3) }
    await settle(10000)
    expect(detailGets(3)).toBeGreaterThan(before)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Cup 3')
  })
})

describe('TV view: up next', () => {
  it('shows the next knockout match large and the next one after it', async () => {
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    const next = await screen.findByRole('region', { name: 'Up next' })
    expect(within(next).getByText('Semifinal 1')).toBeTruthy()
    expect(next.querySelector('.tv-teams').textContent).toBe('Team 1vsTeam 4')
    expect(within(next).getByText('Then:')).toBeTruthy()
    expect(within(next).getByText('Team 2 vs Team 3')).toBeTruthy()
  })

  it('shows the next round robin match and the two after it', async () => {
    details = { 2: roundRobin(2) }
    renderTv('/tv/2')
    const next = await screen.findByRole('region', { name: 'Up next' })
    expect(next.querySelector('.tv-teams').textContent).toBe('Team 1vsTeam 2')
    expect(within(next).getByText('Team 3 vs Team 4')).toBeTruthy()
    expect(within(next).getByText('Team 1 vs Team 3')).toBeTruthy()
    expect(within(next).queryByText('Team 2 vs Team 4')).toBeNull()
  })

  it('shows rotating tables with played markers and who sits out', async () => {
    details = { 3: rotating(3) }
    renderTv('/tv/3')
    const next = await screen.findByRole('region', { name: 'Up next' })
    expect(within(next).getByText('Ann + Dee vs Ben + Cy')).toBeTruthy()
    expect(within(next).getByText('Ann + Ben vs Cy + Dee')).toBeTruthy()
    expect(within(next).getByText('Table 1:')).toBeTruthy()
    expect(within(next).getByText('Table 2:')).toBeTruthy()
    const tables = next.querySelectorAll('.tv-table')
    expect(tables[0].textContent).toContain('6–4 Played')
    expect(tables[1].textContent).not.toContain('Played')
    expect(within(next).getByText('Eve sits out this round.')).toBeTruthy()
  })
})

describe('TV view: leaderboard and bracket', () => {
  it('shows the empty state before the first round robin result', async () => {
    details = { 2: roundRobin(2) }
    renderTv('/tv/2')
    const board = await screen.findByRole('region', { name: 'Leaderboard' })
    expect(within(board).getByText('Rankings start after the first match.')).toBeTruthy()
    expect(board.querySelector('table')).toBeNull()
  })

  it('shows the standings with a cut line for round robin then knockout', async () => {
    details = {
      2: roundRobin(2, {
        format: 'round_robin_knockout', advance_count: 2,
        standings: [row(3, 1, 2, 2), row(1, 2, 2, 1), row(2, 3, 2, 1), row(4, 4, 2, 0)],
      }),
    }
    renderTv('/tv/2')
    const board = await screen.findByRole('region', { name: 'Leaderboard' })
    const rows = board.querySelectorAll('tbody tr')
    expect(rows.length).toBe(4)
    expect(rows[0].textContent).toContain('Team 3')
    expect(board.querySelectorAll('tr.cut-line').length).toBe(1)
    expect(rows[1].classList.contains('cut-line')).toBe(true)
    expect(within(board).getByText('Top 2 go through to the knockout.')).toBeTruthy()
  })

  it('splits a 24 player table into two columns with one cut line', async () => {
    const many = Array.from({ length: 24 }, (_, i) => ({ id: 300 + i, name: `Player ${i + 1}` }))
    details = {
      3: rotating(3, {
        players: many,
        rotating_matches: [],
        advance_count: 8,
        player_standings: many.map((p, i) => ({ ...pstanding(0, i + 1, 3), player_id: p.id, name: p.name })),
      }),
    }
    renderTv('/tv/3')
    const board = await screen.findByRole('region', { name: 'Leaderboard' })
    const tables = board.querySelectorAll('table')
    expect(tables.length).toBe(2)
    expect(tables[0].querySelectorAll('tbody tr').length).toBe(12)
    expect(tables[1].querySelectorAll('tbody tr').length).toBe(12)
    expect(tables[1].querySelector('tbody tr').textContent).toContain('Player 13')
    expect(board.querySelectorAll('tr.cut-line').length).toBe(1)
    expect(tables[0].querySelectorAll('tr.cut-line').length).toBe(1)
  })

  it('shows rotating player standings', async () => {
    details = { 3: rotating(3, { player_standings: P.map((_, i) => pstanding(i, i + 1, 1)) }) }
    renderTv('/tv/3')
    const board = await screen.findByRole('region', { name: 'Leaderboard' })
    expect(board.querySelectorAll('tbody tr').length).toBe(5)
    expect(within(board).getByText('Ann')).toBeTruthy()
  })

  it('shows the bracket in the knockout stage', async () => {
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    const board = await screen.findByRole('region', { name: 'Bracket' })
    expect(board.querySelectorAll('.bracket-round').length).toBe(2)
    expect(within(board).getByText('Semifinal 2')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Leaderboard' })).toBeNull()
  })
})

describe('TV view: finished', () => {
  it('shows the podium and no Live marker', async () => {
    const [a, b, c] = knockout(1).matches
    details = {
      1: knockout(1, {
        finished: true, champion_entrant_id: 1, champion_name: 'Team 1', next_match_ids: [],
        matches: [
          { ...a, winner: 1, game_id: 1 }, { ...b, winner: 2, game_id: 2 },
          { ...c, entrant_a: 1, entrant_b: 2, winner: 1, game_id: 3, score_a: 10, score_b: 7, score_recorded: true },
        ],
      }),
    }
    renderTv('/tv/1')
    const podium = await screen.findByRole('region', { name: 'Result' })
    expect(within(podium).getByText('Team 1')).toBeTruthy()
    expect(within(podium).getByText('10–7')).toBeTruthy()
    expect(screen.queryByText('Live')).toBeNull()
    expect(screen.queryByText('Reconnecting')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull()
    expect(screen.getByText('Finished')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Bracket' })).toBeTruthy()
  })
})

describe('TV view: staying fresh', () => {
  it('shows the stage line and the Live marker', async () => {
    details = { 2: roundRobin(2) }
    renderTv('/tv/2')
    await screen.findByText('Round robin · 0 of 4 matches played')
    expect(screen.getByText('Live')).toBeTruthy()
  })

  it('refetches when an event reports a newer version, without any interaction', async () => {
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    await screen.findByRole('region', { name: 'Up next' })
    const before = detailGets(1)
    details = { 1: knockout(1, { version: 2, next_match_ids: [12], name: 'Cup updated' }) }
    act(() => MockEventSource.instances[0].emit('changed', { tournament_id: 1, version: 2 }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Cup updated' })).toBeTruthy()
    expect(detailGets(1)).toBe(before + 1)
    expect(screen.getByRole('region', { name: 'Up next' }).querySelector('.tv-teams').textContent).toBe('Team 2vsTeam 3')
  })

  it('ignores an event that is not newer', async () => {
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    await screen.findByRole('region', { name: 'Up next' })
    const before = detailGets(1)
    act(() => MockEventSource.instances[0].emit('changed', { tournament_id: 1, version: 1 }))
    expect(detailGets(1)).toBe(before)
  })

  it('keeps the old data and says Reconnecting when a refetch fails, then recovers', async () => {
    vi.useFakeTimers()
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    await settle(10)
    expect(screen.getByText('Live')).toBeTruthy()
    details = { 1: 'fail' }
    act(() => MockEventSource.instances[0].emit('changed', { tournament_id: 1, version: 2 }))
    await settle(10)
    expect(screen.getByText('Reconnecting')).toBeTruthy()
    expect(screen.queryByText('Live')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Cup 1')
    expect(screen.getByRole('region', { name: 'Up next' }).textContent).toContain('Semifinal 1')
    details = { 1: knockout(1, { version: 2 }) }
    await settle(30000)
    expect(screen.getByText('Live')).toBeTruthy()
  })

  it('shows Reconnecting while the event stream is down', async () => {
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    await screen.findByRole('region', { name: 'Up next' })
    act(() => MockEventSource.instances[0].emit('error'))
    expect(await screen.findByText('Reconnecting')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Up next' }).textContent).toContain('Semifinal 1')
  })

  it('polls the tournament every 30 seconds as a safety net', async () => {
    vi.useFakeTimers()
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    await settle(10)
    const before = detailGets(1)
    details = { 1: knockout(1, { name: 'Cup polled' }) }
    await settle(29000)
    expect(detailGets(1)).toBe(before)
    await settle(1000)
    expect(detailGets(1)).toBe(before + 1)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Cup polled')
  })

  it('refetches when the tab becomes visible again', async () => {
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    await screen.findByRole('region', { name: 'Up next' })
    const before = detailGets(1)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(detailGets(1)).toBe(before + 1))
  })

  it('asks for a screen wake lock', async () => {
    const request = vi.fn(async () => ({ released: false, release: vi.fn(async () => {}) }))
    vi.stubGlobal('navigator', { ...navigator, wakeLock: { request } })
    details = { 1: knockout(1) }
    renderTv('/tv/1')
    await screen.findByRole('region', { name: 'Up next' })
    expect(request).toHaveBeenCalledWith('screen')
  })

  it('has no buttons, links or form fields', async () => {
    for (const [path, body] of [['/tv/1', knockout(1)], ['/tv/2', roundRobin(2)], ['/tv/3', rotating(3)]]) {
      details = { [path.slice(-1)]: body }
      const { container, unmount } = renderTv(path)
      await screen.findByRole('region', { name: 'Up next' })
      expect(container.querySelectorAll('button, a, input, select, textarea, [role="button"]').length).toBe(0)
      unmount()
    }
  })
})
