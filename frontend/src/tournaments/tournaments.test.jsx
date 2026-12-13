import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TournamentPage from './TournamentPage'
import TournamentList from './TournamentList'
import NewTournament from './NewTournament'
import Toast from '../components/Toast'

// ---------- fixtures ----------

const ENTRANTS = [
  { id: 1, seed: 1, name: 'Ann', players: [{ id: 101, name: 'Ann' }] },
  { id: 2, seed: 2, name: 'Ben', players: [{ id: 102, name: 'Ben' }] },
  { id: 3, seed: 3, name: 'Cy', players: [{ id: 103, name: 'Cy' }] },
  { id: 4, seed: 4, name: 'Dee', players: [{ id: 104, name: 'Dee' }] },
]

function ko(overrides = {}) {
  return {
    id: 7, name: 'Office Cup', game_type: 'singles', format: 'knockout', advance_count: null,
    stage: 'knockout', version: 1, created_at: '2026-12-13T00:00:00Z', entrant_count: 4,
    finished: false, champion_entrant_id: null, champion_name: '',
    entrants: ENTRANTS,
    matches: [
      { id: 11, stage: 'knockout', round: 1, slot: 0, label: 'Semifinal 1', entrant_a: 1, entrant_b: 4, winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null },
      { id: 12, stage: 'knockout', round: 1, slot: 1, label: 'Semifinal 2', entrant_a: 2, entrant_b: 3, winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null },
      { id: 13, stage: 'knockout', round: 2, slot: 0, label: 'Final', entrant_a: null, entrant_b: null, winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null },
    ],
    standings: [], next_match_ids: [11, 12], sits_out: [], knockout_preview: null,
    ...overrides,
  }
}

function played(m, winner, gameId, extra = {}) {
  const aWon = winner === m.entrant_a
  return { ...m, winner, game_id: gameId, score_a: aWon ? 10 : 0, score_b: aWon ? 0 : 10, played_at: `2026-12-13T0${gameId}:00:00Z`, ...extra }
}

function koFinished() {
  const base = ko()
  const [sf1, sf2, fin] = base.matches
  return ko({
    matches: [
      played(sf1, 1, 1),
      played(sf2, 2, 2),
      played({ ...fin, entrant_a: 1, entrant_b: 2 }, 1, 3),
    ],
    next_match_ids: [], finished: true, champion_entrant_id: 1, champion_name: 'Ann',
  })
}

function rrComplete(preview) {
  return ko({
    format: 'round_robin_knockout', advance_count: 2, stage: 'round_robin',
    matches: [{ id: 21, stage: 'round_robin', round: 1, slot: 0, label: 'Round 1, match 1', entrant_a: 1, entrant_b: 2, winner: 1, bye: false, game_id: 5, score_a: 10, score_b: 0, score_recorded: false, played_at: '2026-12-13T01:00:00Z' }],
    standings: [
      { entrant_id: 1, rank: 1, played: 3, wins: 3, losses: 0, score_for: 0, score_against: 0, score_difference: 0, unscored: 3, tiebreak: '', qualifies: true },
      { entrant_id: 2, rank: 2, played: 3, wins: 2, losses: 1, score_for: 0, score_against: 0, score_difference: 0, unscored: 3, tiebreak: '', qualifies: true },
      { entrant_id: 3, rank: 3, played: 3, wins: 1, losses: 2, score_for: 0, score_against: 0, score_difference: 0, unscored: 3, tiebreak: '', qualifies: false },
    ],
    next_match_ids: [],
    knockout_preview: preview,
  })
}

// ---------- fetch mock ----------

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let routes
let fetchMock

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('foosball_write_token', 'tok')
  routes = []
  fetchMock = vi.fn(async (url, init = {}) => {
    const u = new URL(url)
    const method = init.method || 'GET'
    const path = u.pathname.replace('/api', '') + u.search
    const hit = routes.find((r) => r.method === method && (r.path === path || r.path === u.pathname.replace('/api', '')))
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

function calls(method, pathPart) {
  return fetchMock.mock.calls.filter(([url, init = {}]) => (init.method || 'GET') === method && url.includes(pathPart))
}

function renderPage(readOnly = false) {
  return render(
    <MemoryRouter initialEntries={['/tournaments/7']}>
      <Routes>
        <Route path="/tournaments/:tournamentId" element={<TournamentPage readOnly={readOnly} />} />
        <Route path="/tournaments" element={<p>List page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

// ---------- tests ----------

const afterSF1 = () =>
  ko({
    matches: [played(ko().matches[0], 1, 1, { score_a: 10, score_b: 7, score_recorded: true }), ko().matches[1], { ...ko().matches[2], entrant_a: 1 }],
    next_match_ids: [12],
  })

async function enter(scope, aLabel, a, bLabel, b) {
  await userEvent.type(within(scope).getByLabelText(aLabel), String(a))
  await userEvent.type(within(scope).getByLabelText(bLabel), String(b))
}

describe('recording a result', () => {
  it('saves both scores from the Next up card, then offers Undo', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    on('POST', '/tournaments/7/matches/11/result', [201, afterSF1()])
    on('DELETE', '/tournaments/7/matches/11/result', [200, { applied: true, undone: [], tournament: ko() }])
    renderPage()

    const card = (await screen.findByRole('heading', { name: 'Next up' })).closest('section')
    expect(within(card).queryByRole('button', { name: /won$/ })).toBeNull()
    await enter(card, 'Ann score', 10, 'Dee score', 7)
    expect(within(card).getByText('Ann win 10–7')).toBeTruthy()
    await userEvent.click(within(card).getByRole('button', { name: 'Save result' }))

    const post = calls('POST', '/matches/11/result')[0]
    expect(JSON.parse(post[1].body)).toEqual({ winner_entrant_id: 1, score_a: 10, score_b: 7 })
    expect(post[1].headers.Authorization).toBe('Bearer tok')
    const toast = await screen.findByRole('status')
    expect(toast.textContent).toContain('Ann beat Dee, 10–7.')
    expect(within(toast).queryByRole('button', { name: 'Add score' })).toBeNull()

    // The card moves on to the next match, with empty fields.
    expect(screen.getByLabelText('Ben score').value).toBe('')

    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }))
    expect(calls('DELETE', '/matches/11/result')).toHaveLength(1)
    await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(screen.getByLabelText('Ann score')).toBeTruthy()
  })

  it('derives the winner from the higher score when the second team wins', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    on('POST', '/tournaments/7/matches/11/result', [201, afterSF1()])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Next up' })).closest('section')
    await enter(card, 'Ann score', 4, 'Dee score', 10)
    expect(within(card).getByText('Dee win 10–4')).toBeTruthy()
    await userEvent.click(within(card).getByRole('button', { name: 'Save result' }))
    expect(JSON.parse(calls('POST', '/matches/11/result')[0][1].body)).toEqual({ winner_entrant_id: 4, score_a: 4, score_b: 10 })
    expect((await screen.findByRole('status')).textContent).toContain('Dee beat Ann, 10–4.')
  })

  it('asks for the missing score and focuses its field without calling the server', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Next up' })).closest('section')
    await userEvent.type(within(card).getByLabelText('Ann score'), '10')
    await userEvent.click(within(card).getByRole('button', { name: 'Save result' }))
    expect(within(card).getByRole('alert').textContent).toBe('Enter both scores.')
    expect(document.activeElement).toBe(within(card).getByLabelText('Dee score'))
    expect(calls('POST', '/result')).toHaveLength(0)
  })

  it('shows the server error under the fields and keeps the page usable when recording fails', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    on('POST', '/tournaments/7/matches/11/result', [409, { error: 'this match already has a result; correct it instead' }])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Next up' })).closest('section')
    await enter(card, 'Ann score', 10, 'Dee score', 7)
    await userEvent.click(within(card).getByRole('button', { name: 'Save result' }))
    expect((await within(card).findByRole('alert')).textContent).toContain('already has a result')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('reopens a played match with its scores and Undo', async () => {
    const t = koFinished()
    t.matches[0] = { ...t.matches[0], score_a: 10, score_b: 6, score_recorded: true }
    on('GET', '/tournaments/7', [200, t])
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: /Semifinal 1/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading').textContent).toBe('Semifinal 1')
    expect(within(dialog).getByLabelText('Ann score').value).toBe('10')
    expect(within(dialog).getByLabelText('Dee score').value).toBe('6')
    expect(within(dialog).getByRole('button', { name: 'Undo result' })).toBeTruthy()
  })

  it('opens a winner-only legacy match empty, to add the score', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    on('PUT', '/tournaments/7/matches/11/result', [200, { applied: true, undone: [], tournament: koFinished() }])
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: /Semifinal 1/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Ann score').value).toBe('')
    expect(within(dialog).getByLabelText('Dee score').value).toBe('')
    await enter(dialog, 'Ann score', 10, 'Dee score', 6)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    const put = calls('PUT', '/matches/11/result')[0]
    expect(put[0]).not.toContain('confirm')
    expect(JSON.parse(put[1].body)).toEqual({ winner_entrant_id: 1, score_a: 10, score_b: 6 })
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('does not call the server for a tied or incomplete correction', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: /Semifinal 1/ }))
    const dialog = await screen.findByRole('dialog')
    await enter(dialog, 'Ann score', 5, 'Dee score', 5)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(within(dialog).getByRole('alert').textContent).toMatch(/tied/)
    expect(calls('PUT', '/result')).toHaveLength(0)
  })
})

describe('found in the browser', () => {
  it('lists only the rest of the current round under Next up', async () => {
    const m = (id, round, slot, a, b) => ({ id, stage: 'round_robin', round, slot, label: `Round ${round}, match ${slot + 1}`, entrant_a: a, entrant_b: b, winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null })
    const rr = ko({
      format: 'round_robin', stage: 'round_robin',
      matches: [m(31, 1, 0, 1, 4), m(32, 1, 1, 2, 3), m(33, 2, 0, 1, 3), m(34, 2, 1, 4, 2)],
      next_match_ids: [31, 32, 33, 34],
      standings: ENTRANTS.map((e) => ({ entrant_id: e.id, rank: 1, played: 0, wins: 0, losses: 0, score_for: 0, score_against: 0, score_difference: 0, unscored: 0, tiebreak: '', qualifies: false })),
    })
    on('GET', '/tournaments/7', [200, rr])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Next up' })).closest('section')
    expect(within(card).getByText('Ben vs Cy')).toBeTruthy()
    expect(within(card).queryByText('Ann vs Cy')).toBeNull() // round 2 isn't listed yet
  })

  it('shows two other matches, and the rest behind "Show N more"', async () => {
    const m = (id, slot, a, b) => ({ id, stage: 'round_robin', round: 1, slot, label: `Round 1, match ${slot + 1}`, entrant_a: a, entrant_b: b, winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null })
    const entrants = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({ id, seed: id, name: `T${id}`, players: [{ id: 100 + id, name: `T${id}` }] }))
    const rr = ko({
      format: 'round_robin', stage: 'round_robin', entrants, entrant_count: 8,
      matches: [m(31, 0, 1, 2), m(32, 1, 3, 4), m(33, 2, 5, 6), m(34, 3, 7, 8), m(35, 4, 1, 3)],
      next_match_ids: [31, 32, 33, 34, 35], standings: [],
    })
    on('GET', '/tournaments/7', [200, rr])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Next up' })).closest('section')
    expect(within(card).getByText('T3 vs T4')).toBeTruthy()
    expect(within(card).getByText('T5 vs T6')).toBeTruthy()
    expect(within(card).getByText('T7 vs T8').closest('[hidden]')).toBeTruthy()
    expect(within(card).getByText('T1 vs T3').closest('[hidden]')).toBeTruthy()
    expect(within(card).getAllByRole('button', { name: 'Play this next' })).toHaveLength(2)

    await userEvent.click(within(card).getByRole('button', { name: 'Show 2 more' }))
    expect(within(card).getByText('T7 vs T8').closest('[hidden]')).toBeNull()
    const buttons = within(card).getAllByRole('button', { name: 'Play this next' })
    expect(buttons).toHaveLength(4)
    await userEvent.click(buttons[2])
    expect(within(card).getByLabelText('T7 score')).toBeTruthy()
  })

  it('shows every other match when there are only two, with no disclosure', async () => {
    const m = (id, slot, a, b) => ({ id, stage: 'round_robin', round: 1, slot, label: `Round 1, match ${slot + 1}`, entrant_a: a, entrant_b: b, winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null })
    on('GET', '/tournaments/7', [200, ko({ format: 'round_robin', stage: 'round_robin', matches: [m(31, 0, 1, 2), m(32, 1, 3, 4), m(33, 2, 1, 3)], next_match_ids: [31, 32, 33] })])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Next up' })).closest('section')
    expect(within(card).getAllByRole('button', { name: 'Play this next' })).toHaveLength(2)
    expect(within(card).queryByRole('button', { name: /Show \d+ more/ })).toBeNull()
  })

  it('does not say who is through before the round robin is settled', async () => {
    const t = rrComplete(null)
    t.next_match_ids = [21]
    t.matches[0] = { ...t.matches[0], winner: null, game_id: null }
    on('GET', '/tournaments/7', [200, t])
    renderPage()
    await screen.findByRole('heading', { name: 'Next up' })
    expect(screen.queryByText('Through')).toBeNull()
  })

  it('clears a stale Undo when another match is opened', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    on('POST', '/tournaments/7/matches/11/result', [201, afterSF1()])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Next up' })).closest('section')
    await enter(card, 'Ann score', 10, 'Dee score', 7)
    await userEvent.click(within(card).getByRole('button', { name: 'Save result' }))
    expect(await screen.findByRole('status')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /Semifinal 1/ }))
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('changing a winner that later matches depend on', () => {
  const undone = [{ match_id: 13, label: 'Final', entrant_a: 1, entrant_b: 2, winner: 1 }]

  it('names the matches it would undo and needs an explicit confirm', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    on('PUT', '/tournaments/7/matches/11/result', () => [409, { error: 'changing the winner undoes 1 later match(es); confirm to continue', details: { applied: false, undone } }])
    on('PUT', '/tournaments/7/matches/11/result?confirm=true', [200, { applied: true, undone, tournament: ko() }])
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: /Semifinal 1/ }))
    const dialog = await screen.findByRole('dialog')
    await enter(dialog, 'Ann score', 3, 'Dee score', 10)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByRole('heading').textContent).toBe('Change the winner of Semifinal 1?')
    expect(confirm.textContent).toContain("Ann won. You're changing it to Dee.")
    expect(confirm.textContent).toContain('Final: Ann vs Ben')
    // The safe choice has focus, so Enter can't destroy anything.
    expect(document.activeElement).toBe(within(confirm).getByRole('button', { name: 'Keep original result' }))

    await userEvent.click(within(confirm).getByRole('button', { name: 'Change and undo 1' }))
    const confirmed = calls('PUT', '/matches/11/result?confirm=true')
    expect(confirmed).toHaveLength(1)
    expect(JSON.parse(confirmed[0][1].body)).toEqual({ winner_entrant_id: 4, score_a: 3, score_b: 10 })
    await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('does nothing when the organizer keeps the original result or presses Escape', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    on('PUT', '/tournaments/7/matches/11/result', [409, { error: 'x', details: { applied: false, undone } }])
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: /Semifinal 1/ }))
    await enter(await screen.findByRole('dialog'), 'Ann score', 3, 'Dee score', 10)
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await userEvent.keyboard('{Escape}')

    await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(calls('PUT', 'confirm=true')).toHaveLength(0)
    // Back on the match dialog, nothing lost.
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('asks before an undo that clears later matches', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    on('DELETE', '/tournaments/7/matches/11/result', [409, { error: 'x', details: { applied: false, undone } }])
    on('DELETE', '/tournaments/7/matches/11/result?confirm=true', [200, { applied: true, undone, tournament: ko() }])
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: /Semifinal 1/ }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Undo result' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByRole('heading').textContent).toBe('Undo the result of Semifinal 1?')
    await userEvent.click(within(confirm).getByRole('button', { name: 'Undo and clear 1' }))
    expect(calls('DELETE', 'confirm=true')).toHaveLength(1)
  })
})

describe('round robin to knockout', () => {
  it('shows the cut line and pairings, and starts the knockout on request', async () => {
    on('GET', '/tournaments/7', [200, rrComplete({ ready: true, qualifier_entrant_ids: [1, 2], pairings: [{ entrant_a: 1, entrant_b: 2 }] })])
    on('POST', '/tournaments/7/knockout', [200, ko({ format: 'round_robin_knockout', advance_count: 2 })])
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Round robin complete' })).toBeTruthy()
    expect(screen.getByText('Ann vs Ben')).toBeTruthy()
    expect(screen.getAllByText('Top 2 go through to the knockout.').length).toBeGreaterThan(0)
    expect(calls('POST', '/knockout')).toHaveLength(0) // nothing happens until asked

    await userEvent.click(screen.getByRole('button', { name: 'Start knockout' }))
    expect(calls('POST', '/knockout')).toHaveLength(1)
    expect(await screen.findByRole('tab', { name: 'Bracket', selected: true })).toBeTruthy()
  })

  it('explains a tie for the last place instead of offering the button', async () => {
    on('GET', '/tournaments/7', [200, rrComplete({ ready: false, blocked: 'tied', tied_entrant_ids: [2, 3] })])
    renderPage()
    expect((await screen.findByRole('note')).textContent).toContain('Ben, Cy are tied for the last knockout place')
    expect(screen.queryByRole('button', { name: 'Start knockout' })).toBeNull()
  })
})

describe('spectator view', () => {
  it('shows the matches but no controls', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    renderPage(true)
    const result = await screen.findByRole('region', { name: 'Result' })
    expect(result.textContent).toContain('1stAnn')
    expect(screen.queryByRole('button', { name: /won$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Semifinal 1/ })).toBeNull()
  })

  it('has no record buttons on the next match', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    renderPage(true)
    expect(await screen.findByRole('heading', { name: 'Next up' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ann won' })).toBeNull()
    expect(screen.queryByLabelText('Ann score')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save result' })).toBeNull()
  })
})

describe('bracket on a phone', () => {
  it('shows one round at a time', async () => {
    vi.stubGlobal('matchMedia', (q) => ({ matches: q.includes('max-width: 599px'), addEventListener() {}, removeEventListener() {} }))
    on('GET', '/tournaments/7', [200, ko()])
    renderPage()
    expect((await screen.findByText(/\(1 of 2\)/)).parentElement.textContent).toContain('Semifinals')
    expect(screen.queryByRole('region', { name: 'Final' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Next round' }))
    expect(screen.getByText(/\(2 of 2\)/).parentElement.textContent).toContain('Final')
    expect(screen.getByRole('button', { name: 'Next round' }).disabled).toBe(true)
  })
})

describe('creating a doubles tournament', () => {
  it('pairs players by tapping, handles an odd one out, and creates it', async () => {
    const players = ['Ann', 'Ben', 'Cy', 'Dee', 'Eve'].map((name, i) => ({ id: i + 1, name, rating: 1500 }))
    on('GET', '/players', [200, players])
    on('POST', '/tournaments', [201, { ...ko(), id: 9 }])

    render(
      <MemoryRouter initialEntries={['/tournaments/new']}>
        <Routes>
          <Route path="/tournaments/new" element={<NewTournament />} />
          <Route path="/tournaments/:id" element={<p>Tournament page</p>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByLabelText('Name').value).toMatch(/^Tournament, /)
    await userEvent.click(screen.getByLabelText('Doubles (fixed teams)'))
    await userEvent.click(screen.getByLabelText('Round robin'))
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))

    await screen.findByRole('checkbox', { name: /^Ann/ })
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByText(/5 selected/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Next: teams' }))

    for (const name of ['Ann', 'Ben', 'Cy', 'Dee']) {
      await userEvent.click(screen.getByRole('button', { name }))
    }
    expect(screen.getByText('Team 1: Ann + Ben')).toBeTruthy()
    expect(screen.getByText('Team 2: Cy + Dee')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toContain('Eve needs a partner or sits out.')
    const create = screen.getByRole('button', { name: 'Create tournament' })
    expect(create.disabled).toBe(true)

    await userEvent.click(screen.getByRole('button', { name: 'Eve sits out' }))
    expect(create.disabled).toBe(false)
    await userEvent.click(create)

    const body = JSON.parse(calls('POST', '/tournaments')[0][1].body)
    expect(body).toEqual({ name: expect.stringMatching(/^Tournament, /), game_type: 'doubles', format: 'round_robin', teams: [[1, 2], [3, 4]] })
    expect(await screen.findByText('Tournament page')).toBeTruthy()
    expect(localStorage.getItem('foosball_last_tournament_format')).toBe('round_robin')
  })

  it('sends how many go through for the combined format and blocks impossible numbers', async () => {
    const players = ['Ann', 'Ben', 'Cy'].map((name, i) => ({ id: i + 1, name, rating: 1500 }))
    on('GET', '/players', [200, players])
    on('POST', '/tournaments', [201, { ...ko(), id: 9 }])
    render(
      <MemoryRouter initialEntries={['/tournaments/new']}>
        <Routes>
          <Route path="/tournaments/new" element={<NewTournament />} />
          <Route path="/tournaments/:id" element={<p>Tournament page</p>} />
        </Routes>
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByLabelText('Round robin, then knockout'))
    const advance = screen.getByLabelText('How many go through to the knockout')
    expect(advance.value).toBe('4')
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await screen.findByRole('checkbox', { name: /^Ann/ })
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }))

    // 4 can't go through from 3 teams.
    expect(screen.getByRole('button', { name: 'Create tournament' }).disabled).toBe(true)
    expect(screen.getByText('Between 2 and 3 teams can go through.')).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await userEvent.clear(screen.getByLabelText('How many go through to the knockout'))
    await userEvent.type(screen.getByLabelText('How many go through to the knockout'), '2')
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create tournament' }))
    const body = JSON.parse(calls('POST', '/tournaments')[0][1].body)
    expect(body.advance_count).toBe(2)
    expect(body.teams).toEqual([[1], [2], [3]])
  })
})

describe('Toast', () => {
  it('dismisses itself after the duration, but not while hovered', () => {
    vi.useFakeTimers()
    const onDismiss = vi.fn()
    render(<Toast message="Ann won." duration={1000} onDismiss={onDismiss} actions={[{ label: 'Undo', onClick() {} }]} />)

    const toast = screen.getByRole('status')
    act(() => { vi.advanceTimersByTime(400) })
    fireEvent.mouseEnter(toast)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(onDismiss).not.toHaveBeenCalled()

    fireEvent.mouseLeave(toast)
    act(() => { vi.advanceTimersByTime(500) })
    expect(onDismiss).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(200) })
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})

describe('archiving and deleting', () => {
  it('deletes after a confirm that names how many games go, then returns to the list', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    on('DELETE', '/tournaments/7', [200, { message: 'Tournament deleted and ratings recalculated' }])
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete tournament' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByRole('heading').textContent).toBe('Delete Office Cup?')
    expect(confirm.textContent).toContain('its 3 games')
    expect(confirm.textContent).toContain("can't be undone")
    expect(document.activeElement).toBe(within(confirm).getByRole('button', { name: 'Keep tournament' }))
    expect(calls('DELETE', '/tournaments/7')).toHaveLength(0)

    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete tournament' }))
    expect(calls('DELETE', '/tournaments/7')).toHaveLength(1)
    expect(await screen.findByText('List page')).toBeTruthy()
  })

  it('keeps the tournament when the organizer backs out', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete tournament' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Keep tournament' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(calls('DELETE', '/tournaments/7')).toHaveLength(0)
  })

  it('archives, which makes the page read-only, and restores', async () => {
    const archived = { ...ko(), archived_at: '2026-12-13T03:00:00Z' }
    on('GET', '/tournaments/7', [200, ko()])
    on('POST', '/tournaments/7/archive', [200, archived])
    on('POST', '/tournaments/7/unarchive', [200, ko()])
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Manage tournament' }))
    await userEvent.click(screen.getByRole('button', { name: 'Archive tournament' }))
    expect(calls('POST', '/archive')).toHaveLength(1)
    expect((await screen.findByRole('note')).textContent).toContain('Archived.')
    expect(screen.queryByLabelText('Ann score')).toBeNull()
    expect(screen.queryByRole('button', { name: /Semifinal 1/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Delete tournament' })).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Restore tournament' }))
    expect(calls('POST', '/unarchive')).toHaveLength(1)
    expect(await screen.findByLabelText('Ann score')).toBeTruthy()
  })

  it('says a tournament with no games leaves ratings alone', async () => {
    on('GET', '/tournaments/7', [200, ko()])
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Manage tournament' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete tournament' }))
    expect((await screen.findByRole('alertdialog')).textContent).toContain('ratings are not affected')
  })

  it('has no manage controls in the spectator view', async () => {
    on('GET', '/tournaments/7', [200, koFinished()])
    renderPage(true)
    await screen.findByRole('region', { name: 'Result' })
    expect(screen.queryByRole('button', { name: 'Delete tournament' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Archive tournament' })).toBeNull()
  })

  it('lists archived tournaments separately for the organizer', async () => {
    on('GET', '/tournaments', [200, [
      { ...ko(), id: 1, name: 'Live Cup' },
      { ...ko(), id: 2, name: 'Old Cup', finished: true, archived_at: '2026-12-01T00:00:00Z' },
    ]])
    render(<MemoryRouter><TournamentList /></MemoryRouter>)
    const archivedSection = (await screen.findByRole('heading', { name: 'Archived (1)' })).closest('section')
    expect(within(archivedSection).getByText('Old Cup')).toBeTruthy()
    expect(within(archivedSection).queryByText('Live Cup')).toBeNull()
    expect(calls('GET', 'include_archived=true')).toHaveLength(1)
  })

  it('does not ask for archived tournaments in the spectator list', async () => {
    on('GET', '/tournaments', [200, []])
    render(<MemoryRouter><TournamentList readOnly /></MemoryRouter>)
    await screen.findByText('No tournaments yet.')
    expect(calls('GET', 'include_archived')).toHaveLength(0)
  })
})
