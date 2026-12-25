import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TournamentPage from './TournamentPage'
import NewTournament from './NewTournament'
import TournamentList from './TournamentList'
import { parseRequiredScores } from './scores'

// ---------- fixtures ----------

const P = [['Ann', 1600], ['Ben', 1550], ['Cy', 1500], ['Dee', 1450], ['Eve', 1400]].map(([name, rating], i) => ({ id: 101 + i, name, rating }))
const pl = (i) => ({ id: P[i].id, name: P[i].name })
const roster = (n) => P.slice(0, n).map((p, i) => ({ id: p.id, name: p.name, seed: i + 1 }))

function game(id, round, court, a, b, result) {
  return {
    id, round, court, label: `Round ${round}, table ${court + 1}`,
    team_a: a.map(pl), team_b: b.map(pl),
    game_id: result ? id + 1000 : null,
    score_a: result ? result[0] : null, score_b: result ? result[1] : null,
    played_at: result ? `2026-12-13T0${round}:00:00Z` : null,
  }
}

function standing(i, rank, points, against, extra = {}) {
  return {
    player_id: P[i].id, name: P[i].name, rank, played: 1, sat_out: 0, wins: points > against ? 1 : 0, losses: points > against ? 0 : 1,
    points, points_against: against, point_difference: points - against, tiebreak: '', qualifies: false, ...extra,
  }
}

// 5 players, 3 rounds. Round 1: Ann + Dee v Ben + Cy, Eve sits out.
function rot(overrides = {}) {
  const matches = overrides.rotating_matches || [game(1, 1, 0, [0, 3], [1, 2])]
  return {
    id: 7, name: 'Mexicano Night', game_type: 'doubles', format: 'rotating_partners', advance_count: null,
    stage: 'rotating', version: 1, created_at: '2026-12-13T00:00:00Z', entrant_count: 5,
    finished: false, champion_entrant_id: null, champion_player_id: null, champion_name: '', rounds: 3,
    entrants: [], matches: [], standings: [], next_match_ids: [], sits_out: [], knockout_preview: null,
    players: roster(5),
    rotating_matches: matches,
    player_standings: P.map((_, i) => standing(i, 1, 0, 0, { played: 0, wins: 0, losses: 0 })),
    rotating_sits_out: [{ round: 1, player_ids: [P[4].id] }],
    current_round: 1,
    next_rotating_match_ids: matches.filter((m) => !m.game_id).map((m) => m.id),
    final_preview: null,
    ...overrides,
  }
}

// ---------- fetch mock ----------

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
})

const on = (method, path, respond) => routes.unshift({ method, path, respond })
const calls = (method, part) => fetchMock.mock.calls.filter(([url, init = {}]) => (init.method || 'GET') === method && url.includes(part))

function renderPage(readOnly = false) {
  return render(
    <MemoryRouter initialEntries={['/tournaments/7']}>
      <Routes>
        <Route path="/tournaments/:tournamentId" element={<TournamentPage readOnly={readOnly} />} />
      </Routes>
    </MemoryRouter>,
  )
}

// ---------- tests ----------

describe('scores', () => {
  it('needs both whole, untied scores', () => {
    expect(parseRequiredScores('10', '')).toEqual({ error: 'Enter both scores.', field: 'b' })
    expect(parseRequiredScores('10', '1.5').error).toMatch(/whole numbers/)
    expect(parseRequiredScores('-1', '3').error).toMatch(/whole numbers/)
    expect(parseRequiredScores('7', '7').error).toMatch(/tied/)
    expect(parseRequiredScores(' 10 ', '6')).toEqual({ scores: { score_a: 10, score_b: 6 } })
  })
})

describe('current round', () => {
  it('shows the tables and who sits out, and saves both scores', async () => {
    on('GET', '/tournaments/7', [200, rot()])
    const round2 = rot({
      rotating_matches: [game(1, 1, 0, [0, 3], [1, 2], [10, 7]), game(2, 2, 0, [0, 4], [3, 1])],
      current_round: 2,
      rotating_sits_out: [{ round: 1, player_ids: [P[4].id] }, { round: 2, player_ids: [P[2].id] }],
    })
    on('POST', '/tournaments/7/rotating/1/result', [201, round2])
    renderPage()

    const card = (await screen.findByRole('heading', { name: 'Round 1 of 3' })).closest('section')
    expect(within(card).getByText('Ann + Dee')).toBeTruthy()
    expect(within(card).getByText('Ben + Cy')).toBeTruthy()
    expect(within(card).getByText('Eve sits out this round.')).toBeTruthy()
    expect(screen.getByText('Round 1 of 3', { selector: '.stage-line' })).toBeTruthy()
    expect(screen.getByText('Doubles, rotating partners')).toBeTruthy()

    await userEvent.type(within(card).getByLabelText('Ann + Dee score'), '10')
    await userEvent.type(within(card).getByLabelText('Ben + Cy score'), '7')
    await userEvent.click(within(card).getByRole('button', { name: 'Save table 1' }))

    const post = calls('POST', '/rotating/1/result')[0]
    expect(JSON.parse(post[1].body)).toEqual({ score_a: 10, score_b: 7 })
    expect(post[1].headers.Authorization).toBe('Bearer tok')
    expect((await screen.findByRole('status')).textContent).toContain('Ann + Dee beat Ben + Cy, 10–7.')
    // The next round shows straight away, from the response.
    expect(await screen.findByRole('heading', { name: 'Round 2 of 3' })).toBeTruthy()
    expect(screen.getByText('Ann + Eve')).toBeTruthy()
  })

  it('shows progress and saved tables as one line with an Edit action', async () => {
    const t = rot({
      rotating_matches: [game(1, 1, 0, [0, 3], [1, 2], [7, 5]), game(2, 1, 1, [0, 1], [2, 3])],
      next_rotating_match_ids: [2],
      rotating_sits_out: [],
    })
    on('GET', '/tournaments/7', [200, t])
    on('PUT', '/tournaments/7/rotating/1/result', [200, t])
    renderPage()

    const card = (await screen.findByRole('heading', { name: 'Round 1 of 3' })).closest('section')
    expect(within(card).getByText(/1 of 2 tables saved/)).toBeTruthy()
    const saved = within(card).getByText('Table 1: Ann + Dee 7–5 Ben + Cy').closest('.rotating-saved')
    expect(saved.textContent).toContain('Saved')
    expect(within(card).getByRole('button', { name: 'Save table 2' })).toBeTruthy()
    expect(within(card).queryByRole('button', { name: 'Save table 1' })).toBeNull()

    await userEvent.click(within(saved).getByRole('button', { name: 'Edit table 1' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Ann + Dee score').value).toBe('7')
    expect(within(dialog).getByLabelText('Ben + Cy score').value).toBe('5')
    expect(within(dialog).getByRole('button', { name: 'Undo result' })).toBeTruthy()
  })

  it('hides Edit in the spectator view, where progress still shows has no Edit action', async () => {
    const t = rot({
      rotating_matches: [game(1, 1, 0, [0, 3], [1, 2], [7, 5]), game(2, 1, 1, [0, 1], [2, 3])],
      next_rotating_match_ids: [2],
    })
    on('GET', '/tournaments/7', [200, t])
    renderPage(true)
    const card = (await screen.findByRole('heading', { name: 'Round 1 of 3' })).closest('section')
    expect(within(card).getByText(/1 of 2 tables saved/)).toBeTruthy()
    expect(within(card).queryByRole('button', { name: /Edit/ })).toBeNull()
  })

  it('checks scores before calling the server', async () => {
    on('GET', '/tournaments/7', [200, rot()])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Round 1 of 3' })).closest('section')
    await userEvent.type(within(card).getByLabelText('Ann + Dee score'), '10')
    await userEvent.click(within(card).getByRole('button', { name: 'Save table 1' }))
    expect(within(card).getByRole('alert').textContent).toBe('Enter both scores.')
    await userEvent.type(within(card).getByLabelText('Ben + Cy score'), '10')
    await userEvent.click(within(card).getByRole('button', { name: 'Save table 1' }))
    expect(within(card).getByRole('alert').textContent).toMatch(/tied/)
    expect(calls('POST', '/result')).toHaveLength(0)
  })

  it('shows a server error on the table that failed', async () => {
    on('GET', '/tournaments/7', [200, rot()])
    on('POST', '/tournaments/7/rotating/1/result', [409, { error: 'this game already has a result; correct it instead' }])
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Round 1 of 3' })).closest('section')
    await userEvent.type(within(card).getByLabelText('Ann + Dee score'), '10')
    await userEvent.type(within(card).getByLabelText('Ben + Cy score'), '4')
    await userEvent.click(within(card).getByRole('button', { name: 'Save table 1' }))
    expect((await within(card).findByRole('alert')).textContent).toContain('already has a result')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('has no score forms on the spectator view', async () => {
    on('GET', '/tournaments/7', [200, rot()])
    renderPage(true)
    const card = (await screen.findByRole('heading', { name: 'Round 1 of 3' })).closest('section')
    expect(within(card).queryByRole('button', { name: /Save table/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Manage tournament' })).toBeNull()
  })
})

describe('table and rounds', () => {
  it('ranks players by points with tiebreak and sit-out notes', async () => {
    on('GET', '/tournaments/7', [200, rot({
      rotating_matches: [game(1, 1, 0, [0, 3], [1, 2], [10, 7]), game(2, 2, 0, [0, 4], [3, 1])],
      current_round: 2,
      player_standings: [
        standing(0, 1, 10, 7, { tiebreak: 'tied' }), standing(3, 1, 10, 7, { tiebreak: 'tied' }),
        standing(1, 3, 7, 10), standing(2, 3, 7, 10), standing(4, 5, 0, 0, { played: 0, sat_out: 1, wins: 0, losses: 0 }),
      ],
    })])
    renderPage()
    const table = await screen.findByRole('table', { name: 'Player table' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual(['AnnTied', 'DeeTied', 'Ben', 'Cy', 'EveSat out 1'])
    expect(within(rows[0]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['1', '1', '1', '10', '+3'])
  })

  it('lists rounds and corrects a played game from them', async () => {
    const t = rot({
      rotating_matches: [game(1, 1, 0, [0, 3], [1, 2], [10, 7]), game(2, 2, 0, [0, 4], [3, 1])],
      current_round: 2,
    })
    on('GET', '/tournaments/7', [200, t])
    on('PUT', '/tournaments/7/rotating/1/result', [200, t])
    renderPage()
    await userEvent.click(await screen.findByRole('tab', { name: 'Rounds' }))
    expect(screen.getByRole('heading', { name: 'Round 2' })).toBeTruthy()
    expect(screen.getByText('Sat out: Eve')).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Round 1, table 1: Ann + Dee 10–7 Ben + Cy' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Ann + Dee score').value).toBe('10')
    await userEvent.clear(within(dialog).getByLabelText('Ben + Cy score'))
    await userEvent.type(within(dialog).getByLabelText('Ben + Cy score'), '9')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(JSON.parse(calls('PUT', '/rotating/1/result')[0][1].body)).toEqual({ score_a: 10, score_b: 9 })
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('confirms an undo that removes the next round draw', async () => {
    const t = rot({
      rotating_matches: [game(1, 1, 0, [0, 3], [1, 2], [10, 7]), game(2, 2, 0, [0, 4], [3, 1])],
      current_round: 2,
    })
    on('GET', '/tournaments/7', [200, t])
    on('DELETE', '/tournaments/7/rotating/1/result', [409, {
      error: 'undoing this result removes the draw for round 2; confirm to continue',
      details: { applied: false, undone: [{ match_id: 2, label: 'Round 2, table 1: Ann + Eve v Dee + Ben' }] },
    }])
    on('DELETE', '/tournaments/7/rotating/1/result?confirm=true', [200, { applied: true, undone: [], tournament: rot() }])
    renderPage()
    await userEvent.click(await screen.findByRole('tab', { name: 'Rounds' }))
    await userEvent.click(screen.getByRole('button', { name: /Round 1, table 1/ }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Undo result' }))

    const confirm = await screen.findByRole('alertdialog', { name: 'Undo the result of Round 1, table 1?' })
    expect(within(confirm).getByText('Round 2, table 1: Ann + Eve v Dee + Ben')).toBeTruthy()
    await userEvent.click(within(confirm).getByRole('button', { name: 'Undo and remove round 2' }))
    expect(calls('DELETE', '?confirm=true')).toHaveLength(1)
    expect(await screen.findByRole('heading', { name: 'Round 1 of 3' })).toBeTruthy()
  })

  it('changes the number of rounds', async () => {
    on('GET', '/tournaments/7', [200, rot()])
    on('PUT', '/tournaments/7/rounds', [200, rot({ rounds: 5 })])
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Manage tournament' }))
    const input = await screen.findByLabelText('Rounds')
    await userEvent.clear(input)
    await userEvent.type(input, '16')
    await userEvent.click(screen.getByRole('button', { name: 'Change rounds' }))
    expect(screen.getByRole('alert').textContent).toMatch(/between 1 and 15/)
    await userEvent.clear(input)
    await userEvent.type(input, '5')
    await userEvent.click(screen.getByRole('button', { name: 'Change rounds' }))
    expect(JSON.parse(calls('PUT', '/rounds')[0][1].body)).toEqual({ rounds: 5 })
    expect(await screen.findByRole('heading', { name: 'Round 1 of 5' })).toBeTruthy()
  })
})

describe('end of the rounds', () => {
  const doneMatches = [game(1, 1, 0, [0, 3], [1, 2], [10, 7])]

  it('names the champion when there is no final', async () => {
    on('GET', '/tournaments/7', [200, rot({
      rounds: 1, rotating_matches: doneMatches, finished: true, champion_player_id: P[0].id, champion_name: 'Ann',
      player_standings: [0, 3, 1, 2, 4].map((i, k) => standing(i, k + 1, 10 - k, 5)),
    })])
    renderPage()
    const result = await screen.findByLabelText('Result')
    expect(result.textContent).toContain('1stAnn')
    expect(screen.queryByRole('heading', { name: /^Round 1 of/ })).toBeNull()
  })

  it('shows the final teams and starts the final', async () => {
    const before = rot({
      rounds: 1, advance_count: 4, rotating_matches: doneMatches,
      player_standings: [0, 3, 1, 2, 4].map((i, k) => standing(i, k + 1, 10 - k, 5, { qualifies: k < 4 })),
      final_preview: {
        ready: true, qualifier_player_ids: [101, 104, 102, 103],
        matches: [{ team_a: [pl(0), pl(2)], team_b: [pl(3), pl(1)] }],
      },
    })
    const after = rot({
      ...before, stage: 'knockout', final_preview: null,
      entrants: [
        { id: 51, seed: 1, name: 'Ann + Cy', players: [pl(0), pl(2)] },
        { id: 52, seed: 2, name: 'Ben + Dee', players: [pl(1), pl(3)] },
      ],
      matches: [{ id: 61, stage: 'knockout', round: 1, slot: 0, label: 'Final', entrant_a: 51, entrant_b: 52, winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null }],
      next_match_ids: [61],
    })
    on('GET', '/tournaments/7', [200, before])
    on('POST', '/tournaments/7/knockout', [200, after])
    renderPage()

    const cut = (await screen.findByRole('heading', { name: 'All rounds played' })).closest('section')
    expect(within(cut).getByText('Ann + Cy vs Dee + Ben')).toBeTruthy()
    expect(within(cut).getAllByText('In the final')).toHaveLength(4)
    await userEvent.click(within(cut).getByRole('button', { name: 'Start final' }))

    expect(calls('POST', '/knockout')).toHaveLength(1)
    expect(await screen.findByLabelText('Ann + Cy score')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Final' }).getAttribute('aria-selected')).toBe('true')
    // Round results are locked once the final starts.
    await userEvent.click(screen.getByRole('tab', { name: 'Rounds' }))
    expect(screen.queryByRole('button', { name: /Round 1, table 1/ })).toBeNull()
  })

  it('explains a tie for the last place in the final', async () => {
    on('GET', '/tournaments/7', [200, rot({
      rounds: 1, advance_count: 4, rotating_matches: doneMatches,
      final_preview: { ready: false, blocked: 'players are tied', tied_player_ids: [102, 103] },
    })])
    renderPage()
    expect((await screen.findByRole('note')).textContent).toContain('Ben, Cy are tied for the last place in the final')
    expect(screen.queryByRole('button', { name: 'Start final' })).toBeNull()
  })
})

describe('setup', () => {
  function setupPage() {
    render(
      <MemoryRouter initialEntries={['/tournaments/new']}>
        <Routes>
          <Route path="/tournaments/new" element={<NewTournament />} />
          <Route path="/tournaments/:tournamentId" element={<p>Created page</p>} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('creates a rotating event with rounds and a final, without a teams step', async () => {
    on('GET', '/players', [200, P])
    on('GET', '/tournaments', [200, []])
    on('POST', '/tournaments', [201, rot()])
    setupPage()

    await userEvent.click(screen.getByLabelText('Rotating partners'))
    expect(screen.queryByRole('group', { name: 'Game type' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await screen.findByRole('checkbox', { name: /^Ann/ })
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }))

    expect(screen.getByText(/5 selected · 1 table a round, 1 sits out/)).toBeTruthy()
    expect(screen.getByLabelText('Rounds').value).toBe('5') // 1 sits out a round: fair after 5
    expect(screen.getByLabelText('Knockout final for the top 8').disabled).toBe(true)
    await userEvent.click(screen.getByLabelText('Knockout final for the top 4'))
    await userEvent.clear(screen.getByLabelText('Rounds'))
    await userEvent.type(screen.getByLabelText('Rounds'), '4')
    await userEvent.click(screen.getByRole('button', { name: 'Create tournament' }))

    const body = JSON.parse(calls('POST', '/tournaments')[0][1].body)
    expect(body).toEqual({
      name: body.name, game_type: 'doubles', format: 'rotating_partners',
      players: P.map((p) => p.id), rounds: 4, advance_count: 4,
    })
    expect(await screen.findByText('Created page')).toBeTruthy()
  })

  it('needs 4 players and a valid number of rounds', async () => {
    on('GET', '/players', [200, P])
    on('GET', '/tournaments', [200, []])
    setupPage()
    await userEvent.click(screen.getByLabelText('Rotating partners'))
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await userEvent.click(await screen.findByRole('checkbox', { name: /^Ann/ }))
    expect(screen.getByText('Pick at least 4 players.')).toBeTruthy()
    for (const name of [/^Ben/, /^Cy/, /^Dee/]) await userEvent.click(screen.getByRole('checkbox', { name }))
    await userEvent.clear(screen.getByLabelText('Rounds'))
    await userEvent.type(screen.getByLabelText('Rounds'), '0')
    expect(screen.getByText('Choose between 1 and 15 rounds.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Create tournament' }).disabled).toBe(true)
  })

  it('suggests fair rounds and says when a choice is uneven', async () => {
    on('GET', '/players', [200, P])
    on('GET', '/tournaments', [200, []])
    setupPage()
    await userEvent.click(screen.getByLabelText('Rotating partners'))
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await screen.findByRole('checkbox', { name: /^Ann/ })
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByText('Fair: everyone sits out once.')).toBeTruthy()
    expect(screen.getByText('5 games: 5 rounds of 1 game. Everyone plays 4.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Use suggested/ })).toBeNull()
    await userEvent.click(screen.getByLabelText('Knockout final for the top 4'))
    expect(screen.getByText('6 games: 5 rounds of 1 game, plus 1 game in the final. Everyone plays 4 before the final.')).toBeTruthy()
    await userEvent.click(screen.getByLabelText('No final: the table decides'))

    await userEvent.clear(screen.getByLabelText('Rounds'))
    await userEvent.type(screen.getByLabelText('Rounds'), '7')
    expect(screen.getByText('Uneven: 2 players sit out once more than the rest. For an even split, play 5 or 10 or 15 rounds.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Use suggested (5)' }))
    expect(screen.getByLabelText('Rounds').value).toBe('5')

    // 4 players: nobody sits out.
    await userEvent.click(screen.getByRole('checkbox', { name: /^Eve/ }))
    expect(screen.getByText('Nobody sits out.')).toBeTruthy()
    expect(screen.getByLabelText('Rounds').value).toBe('3')
  })

  it("selects the last rotating event's players", async () => {
    on('GET', '/players', [200, P])
    on('GET', '/tournaments', [200, [{ id: 7, name: 'Mexicano Night' }]])
    on('GET', '/tournaments/7', [200, rot({ players: roster(4) })])
    setupPage()
    await userEvent.click(screen.getByLabelText('Rotating partners'))
    await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
    await userEvent.click(await screen.findByRole('button', { name: "Select last tournament's players (Mexicano Night)" }))
    await vi.waitFor(() => expect(screen.getByText(/4 selected/)).toBeTruthy())
    expect(screen.getByRole('checkbox', { name: /^Eve/ }).checked).toBe(false)
  })
})

describe('list', () => {
  it('counts players and shows the round', async () => {
    on('GET', '/tournaments', [200, [rot()]])
    render(
      <MemoryRouter>
        <TournamentList />
      </MemoryRouter>,
    )
    expect(await screen.findByText(/Rotating partners · 5 players/)).toBeTruthy()
    expect(screen.getByText('Round 1 of 3')).toBeTruthy()
  })
})

describe('seeding note', () => {
  it('says "Seeded manually" in the format line when the organiser set the order', async () => {
    on('GET', '/tournaments/7', [200, rot({ seeding: 'manual' })])
    renderPage()
    expect((await screen.findByText('Doubles, rotating partners · Seeded manually')).className).toContain('muted')
  })

  it('shows it in the read-only view too, and not for rating seeding', async () => {
    on('GET', '/tournaments/7', [200, rot({ seeding: 'manual' })])
    renderPage(true)
    expect(await screen.findByText('Doubles, rotating partners · Seeded manually')).toBeTruthy()
    cleanup()
    on('GET', '/tournaments/7', [200, rot({ seeding: 'rating' })])
    renderPage()
    expect(await screen.findByText('Doubles, rotating partners')).toBeTruthy()
    expect(screen.queryByText(/Seeded manually/)).toBeNull()
  })
})
