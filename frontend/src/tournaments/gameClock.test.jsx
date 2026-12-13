import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TournamentPage from './TournamentPage'
import NewTournament from './NewTournament'

const NOW = Date.parse('2026-12-13T20:00:00.000Z')
const ENTRANTS = ['Ann', 'Ben', 'Cy', 'Dee'].map((name, i) => ({ id: i + 1, seed: i + 1, name, players: [{ id: 101 + i, name }] }))
const blank = { winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null, clock: null, live_score_a: 0, live_score_b: 0 }

function ko(overrides = {}, sf1 = {}) {
  return {
    id: 7, name: 'Cup', game_type: 'singles', format: 'knockout', advance_count: null, stage: 'knockout', version: 1,
    created_at: '2026-12-13T00:00:00Z', entrant_count: 4, finished: false, champion_entrant_id: null, champion_name: '',
    game_minutes: 5, server_time: new Date(NOW).toISOString(), entrants: ENTRANTS,
    matches: [
      { id: 11, stage: 'knockout', round: 1, slot: 0, label: 'Semifinal 1', entrant_a: 1, entrant_b: 4, ...blank, ...sf1 },
      { id: 12, stage: 'knockout', round: 1, slot: 1, label: 'Semifinal 2', entrant_a: 2, entrant_b: 3, ...blank },
      { id: 13, stage: 'knockout', round: 2, slot: 0, label: 'Final', entrant_a: null, entrant_b: null, ...blank },
    ],
    standings: [], next_match_ids: [11, 12], sits_out: [], knockout_preview: null,
    ...overrides,
  }
}
const running = (elapsed) => ({ clock: { started_at: '2026-12-13T19:59:00Z', paused_at: null, paused_ms: 0, elapsed_ms: elapsed, running: true } })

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
    const path = u.pathname.replace('/api', '')
    const hit = routes.find((r) => r.method === method && r.path === path)
    if (!hit) return json(404, { error: `no mock for ${method} ${path}` })
    const res = typeof hit.respond === 'function' ? hit.respond(init) : hit.respond
    return json(res[0], res[1])
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const on = (method, path, respond) => routes.unshift({ method, path, respond })
const calls = (method, part) => fetchMock.mock.calls.filter(([url, init = {}]) => (init.method || 'GET') === method && url.includes(part))
const body = (call) => JSON.parse(call[1].body)

function renderPage(readOnly = false) {
  return render(
    <MemoryRouter initialEntries={['/tournaments/7']}>
      <Routes>
        <Route path="/tournaments/:tournamentId" element={<TournamentPage readOnly={readOnly} />} />
      </Routes>
    </MemoryRouter>,
  )
}
const card = async () => (await screen.findByRole('heading', { name: 'Next up' })).closest('section')

describe('game clock', () => {
  it('starts, then counts down in step with the server', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    on('GET', '/tournaments/7', [200, ko()])
    on('POST', '/tournaments/7/matches/11/clock', [200, ko({ version: 2 }, running(0))])
    renderPage()
    const c = await card()
    expect(within(c).getByRole('timer').getAttribute('aria-label')).toBe('Time left 5:00')

    await userEvent.click(within(c).getByRole('button', { name: 'Start 5 min' }))
    expect(body(calls('POST', '/matches/11/clock')[0])).toEqual({ action: 'start' })
    await screen.findByRole('button', { name: 'Pause' })

    vi.setSystemTime(NOW + 61_000)
    await act(async () => { await new Promise((r) => setTimeout(r, 300)) })
    expect(within(c).getByRole('timer').getAttribute('aria-label')).toBe('Time left 3:59')
  })

  it("shows time's up and time over", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    on('GET', '/tournaments/7', [200, ko({}, running(5 * 60_000 + 12_000))])
    renderPage()
    const c = await card()
    expect(within(c).getByRole('timer').getAttribute('aria-label')).toBe("Time's up")
    expect(within(c).getByText('+0:12')).toBeTruthy()
  })

  it('pauses, resumes and resets', async () => {
    const paused = { clock: { started_at: '2026-12-13T19:59:00Z', paused_at: '2026-12-13T19:59:30Z', paused_ms: 0, elapsed_ms: 30_000, running: false } }
    on('GET', '/tournaments/7', [200, ko({}, running(10_000))])
    on('POST', '/tournaments/7/matches/11/clock', (init) => {
      const a = JSON.parse(init.body).action
      return [200, a === 'pause' ? ko({ version: 2 }, paused) : a === 'resume' ? ko({ version: 3 }, running(30_000)) : ko({ version: 4 })]
    })
    renderPage()
    const c = await card()
    await userEvent.click(within(c).getByRole('button', { name: 'Pause' }))
    expect(await within(c).findByText('Paused')).toBeTruthy()
    expect(within(c).getByRole('timer').getAttribute('aria-label')).toBe('Time left 4:30')
    await userEvent.click(within(c).getByRole('button', { name: 'Resume' }))
    await userEvent.click(await within(c).findByRole('button', { name: 'Reset' }))
    expect(calls('POST', '/clock').map(body).map((b) => b.action)).toEqual(['pause', 'resume', 'reset'])
    expect(await within(c).findByRole('button', { name: 'Start 5 min' })).toBeTruthy()
  })

  it('has no clock without a time limit, and no controls for spectators', async () => {
    on('GET', '/tournaments/7', [200, ko({ game_minutes: null })])
    const { unmount } = renderPage()
    expect(within(await card()).queryByRole('timer')).toBeNull()
    unmount()
    on('GET', '/tournaments/7', [200, ko({}, running(0))])
    renderPage(true)
    const c = await card()
    expect(within(c).getByRole('timer')).toBeTruthy()
    expect(within(c).queryByRole('button', { name: /Pause|Ann plus 1/ })).toBeNull()
  })
})

describe('live score', () => {
  it('taps +1 and -1 and saves the tally as the result', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    let a = 0
    let version = 1
    on('POST', '/tournaments/7/matches/11/live-score', (init) => {
      const { team, delta } = JSON.parse(init.body)
      if (team === 'a') a += delta
      version++ // the server bumps the version on every write
      return [200, ko({ version }, { live_score_a: a, live_score_b: 0 })]
    })
    on('POST', '/tournaments/7/matches/11/result', [201, ko({ version: 9, next_match_ids: [12] })])
    renderPage()
    const c = await card()
    expect(within(c).getByRole('button', { name: 'Ann minus 1' }).disabled).toBe(true)
    await userEvent.click(within(c).getByRole('button', { name: 'Ann plus 1' }))
    await userEvent.click(within(c).getByRole('button', { name: 'Ann plus 1' }))
    await userEvent.click(within(c).getByRole('button', { name: 'Ann minus 1' }))
    expect(calls('POST', '/live-score').map(body)).toEqual([{ team: 'a', delta: 1 }, { team: 'a', delta: 1 }, { team: 'a', delta: -1 }])
    expect(await within(c).findByLabelText('Ann 1')).toBeTruthy()

    await userEvent.click(within(c).getByRole('button', { name: 'Save Ann won 1–0' }))
    expect(body(calls('POST', '/matches/11/result')[0])).toEqual({ winner_entrant_id: 1, score_a: 1, score_b: 0 })
  })

  it('keeps the newest copy when answers arrive out of order', async () => {
    on('GET', '/tournaments/7', [200, ko({ version: 5 }, { live_score_a: 3 })])
    on('POST', '/tournaments/7/matches/11/live-score', [200, ko({ version: 4 }, { live_score_a: 2 })])
    renderPage()
    const c = await card()
    await userEvent.click(within(c).getByRole('button', { name: 'Ann plus 1' }))
    expect(within(c).getByLabelText('Ann 3')).toBeTruthy()
  })
})

describe('time limit setup', () => {
  it('sends the time limit when creating', async () => {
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
    await userEvent.click(screen.getByLabelText('Knockout'))
    const minutes = screen.getByLabelText('Time limit per game (minutes)')
    await userEvent.type(minutes, '61')
    expect(screen.getByText('Choose between 1 and 60 minutes, or leave it empty.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Next: players' }).disabled).toBe(true)
    await userEvent.clear(minutes)
    await userEvent.type(minutes, '6')
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Select all' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create tournament' }))
    expect(body(calls('POST', '/tournaments')[0]).game_minutes).toBe(6)
  })

  it('changes and removes the limit from Manage', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    on('PUT', '/tournaments/7/game-minutes', (init) => [200, ko({ version: 2, game_minutes: JSON.parse(init.body).minutes })])
    renderPage()
    const field = await screen.findByLabelText('Time limit per game (minutes)')
    await userEvent.clear(field)
    await userEvent.type(field, '8')
    await userEvent.click(screen.getByRole('button', { name: 'Change time limit' }))
    expect(body(calls('PUT', '/game-minutes')[0])).toEqual({ minutes: 8 })
    const again = await screen.findByLabelText('Time limit per game (minutes)')
    await userEvent.clear(again)
    await userEvent.click(screen.getByRole('button', { name: 'Remove time limit' }))
    expect(body(calls('PUT', '/game-minutes')[1])).toEqual({ minutes: null })
    await vi.waitFor(() => expect(screen.queryByRole('timer')).toBeNull())
  })
})
