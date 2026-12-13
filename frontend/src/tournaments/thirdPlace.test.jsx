import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TournamentPage from './TournamentPage'
import NewTournament from './NewTournament'

const ENTRANTS = ['Ann', 'Ben', 'Cy', 'Dee'].map((name, i) => ({ id: i + 1, seed: i + 1, name, players: [{ id: 101 + i, name }] }))
const blank = { winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null }
const m = (id, round, slot, label, a, b, extra = {}) => ({ id, stage: 'knockout', round, slot, label, entrant_a: a, entrant_b: b, ...blank, ...extra })

function ko(overrides = {}) {
  return {
    id: 7, name: 'Cup', game_type: 'singles', format: 'knockout', advance_count: null, stage: 'knockout', version: 1,
    created_at: '2026-12-13T00:00:00Z', entrant_count: 4, finished: false, champion_entrant_id: null, champion_name: '',
    third_place: true, third_place_entrant_id: null, third_place_name: '',
    entrants: ENTRANTS,
    matches: [
      m(11, 1, 0, 'Semifinal 1', 1, 4),
      m(12, 1, 1, 'Semifinal 2', 2, 3),
      m(13, 2, 0, 'Final', null, null),
      m(14, 2, 1, 'Match for 3rd place', null, null),
    ],
    standings: [], next_match_ids: [11, 12], sits_out: [], knockout_preview: null,
    ...overrides,
  }
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let routes
let fetchMock
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('foosball_write_token', 'tok')
  routes = []
  fetchMock = vi.fn(async (url, init = {}) => {
    const u = new URL(url)
    const method = init.method || 'GET'
    const hit = routes.find((r) => r.method === method && r.path === u.pathname.replace('/api', ''))
    return hit ? json(...hit.respond) : json(404, { error: 'no mock' })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const on = (method, path, respond) => routes.unshift({ method, path, respond })

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/tournaments/7']}>
      <Routes>
        <Route path="/tournaments/:tournamentId" element={<TournamentPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('match for 3rd place', () => {
  it('shows it in the bracket waiting for the semifinal losers', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    renderPage()
    const final = await screen.findByRole('region', { name: 'Final' })
    const box = within(final).getByText('Match for 3rd place').closest('.match-box')
    expect(within(box).getByText('Loser of Semifinal 1')).toBeTruthy()
    expect(within(box).getByText('Loser of Semifinal 2')).toBeTruthy()
    expect(within(final).getByText('Winner of Semifinal 1')).toBeTruthy()
  })

  it('names the champion and 3rd place when finished', async () => {
    on('GET', '/tournaments/7', [200, ko({
      finished: true, champion_entrant_id: 1, champion_name: 'Ann', third_place_entrant_id: 3, third_place_name: 'Cy',
      next_match_ids: [],
      matches: [
        m(11, 1, 0, 'Semifinal 1', 1, 4, { winner: 1 }),
        m(12, 1, 1, 'Semifinal 2', 2, 3, { winner: 2 }),
        m(13, 2, 0, 'Final', 1, 2, { winner: 1 }),
        m(14, 2, 1, 'Match for 3rd place', 4, 3, { winner: 3 }),
      ],
    })])
    renderPage()
    const result = await screen.findByLabelText('Result')
    expect(result.textContent).toContain('1stAnn')
    expect(result.textContent).toContain('3rdCy')
  })

  it('is offered at setup and sent when ticked', async () => {
    on('GET', '/players', [200, ENTRANTS.map((e) => ({ id: e.players[0].id, name: e.name, rating: 1500 }))])
    on('GET', '/tournaments', [200, []])
    on('POST', '/tournaments', [201, ko()])
    render(
      <MemoryRouter initialEntries={['/tournaments/new']}>
        <Routes>
          <Route path="/tournaments/new" element={<NewTournament />} />
          <Route path="/tournaments/:id" element={<p>Created</p>} />
        </Routes>
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByLabelText('Round robin'))
    expect(screen.queryByLabelText(/match for 3rd place/)).toBeNull()
    await userEvent.click(screen.getByLabelText('Knockout'))
    await userEvent.click(screen.getByLabelText(/match for 3rd place/))
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await screen.findByRole('checkbox', { name: /^Ann/ })
    for (const n of [/^Ann/, /^Ben/, /^Cy/]) await userEvent.click(screen.getByRole('checkbox', { name: n }))
    expect(screen.getByText('A match for 3rd place needs at least 4 teams in the knockout.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Create tournament' }).disabled).toBe(true)
    await userEvent.click(screen.getByRole('checkbox', { name: /^Dee/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Create tournament' }))
    const post = fetchMock.mock.calls.find(([, init = {}]) => init.method === 'POST')
    expect(JSON.parse(post[1].body).third_place).toBe(true)
  })

  it('offers it for a rotating final only with semifinals', async () => {
    on('GET', '/players', [200, Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, rating: 1500 }))])
    on('GET', '/tournaments', [200, []])
    render(
      <MemoryRouter initialEntries={['/tournaments/new']}>
        <Routes>
          <Route path="/tournaments/new" element={<NewTournament />} />
        </Routes>
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByLabelText('Rotating partners'))
    expect(screen.queryByLabelText(/match for 3rd place/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await screen.findByRole('checkbox', { name: /^P1/ })
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }))
    await userEvent.click(screen.getByLabelText('Knockout final for the top 4'))
    expect(screen.queryByLabelText(/match for 3rd place/)).toBeNull()
    await userEvent.click(screen.getByLabelText('Knockout final for the top 8'))
    expect(screen.getByLabelText(/match for 3rd place/)).toBeTruthy()
  })
})
