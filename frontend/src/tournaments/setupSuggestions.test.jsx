import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import NewTournament from './NewTournament'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let routes
let fetchMock
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('foosball_write_token', 'tok')
  routes = {}
  fetchMock = vi.fn(async (url, init = {}) => {
    const u = new URL(url)
    const key = `${init.method || 'GET'} ${u.pathname.replace('/api', '')}`
    return routes[key] ? json(...routes[key]) : json(404, { error: `no mock for ${key}` })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const PLAYERS = [['Ann', 1600], ['Ben', 1500], ['Cy', 1400], ['Dee', 1300], ['Eve', 1450]].map(([name, rating], i) => ({ id: i + 1, name, rating }))

function setup() {
  render(
    <MemoryRouter initialEntries={['/tournaments/new']}>
      <Routes>
        <Route path="/tournaments/new" element={<NewTournament />} />
      </Routes>
    </MemoryRouter>,
  )
}
const toPlayers = async (doubles) => {
  if (doubles) await userEvent.click(screen.getByLabelText('Doubles (fixed teams)'))
  await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
}

describe('suggest balanced teams', () => {
  it('pairs unpaired players, keeps manual pairs, shows averages, leaves the median out', async () => {
    routes['GET /players'] = [200, PLAYERS]
    routes['GET /tournaments'] = [200, []]
    setup()
    await toPlayers(true)
    await screen.findByRole('checkbox', { name: /^Ann/ })
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next: teams' }))

    await userEvent.click(screen.getByRole('button', { name: 'Eve' }))
    await userEvent.click(screen.getByRole('button', { name: 'Ben' }))
    expect(screen.getByText('Team 1: Eve + Ben')).toBeTruthy()

    // Unpaired: Ann 1600, Cy 1400, Dee 1300 -> median Cy sits out, Ann + Dee paired
    await userEvent.click(screen.getByRole('button', { name: 'Suggest balanced teams' }))
    expect(screen.getByText('Team 1: Eve + Ben')).toBeTruthy()
    expect(screen.getByText('Team 2: Ann + Dee')).toBeTruthy()
    expect(screen.getByText('avg 1450')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toContain('Cy needs a partner or sits out.')
  })
})

describe('same as last time', () => {
  const last = {
    id: 5, name: 'December Cup', game_type: 'doubles',
    entrants: [
      { id: 1, players: [{ id: 1, name: 'Ann' }, { id: 2, name: 'Ben' }] },
      { id: 2, players: [{ id: 3, name: 'Cy' }, { id: 99, name: 'Old' }] },
      { id: 3, players: [{ id: 4, name: 'Dee' }, { id: 5, name: 'Eve' }] },
    ],
  }

  it('is hidden without a previous tournament', async () => {
    routes['GET /players'] = [200, PLAYERS]
    routes['GET /tournaments'] = [200, []]
    setup()
    await toPlayers(false)
    await screen.findByRole('checkbox', { name: /^Ann/ })
    expect(screen.queryByRole('button', { name: /last tournament/ })).toBeNull()
  })

  it('adds to the selection, skips archived players, and restores intact pairs', async () => {
    routes['GET /players'] = [200, PLAYERS.slice(0, 5)]
    routes['GET /tournaments'] = [200, [{ id: 5, name: 'December Cup' }, { id: 4, name: 'Older' }]]
    routes['GET /tournaments/5'] = [200, last]
    setup()
    await toPlayers(true)
    await screen.findByRole('checkbox', { name: /^Ann/ })
    const btn = await screen.findByRole('button', { name: "Select last tournament's players (December Cup)" })
    expect(fetchMock.mock.calls.some(([u]) => u.includes('include_archived=true'))).toBe(true)

    await userEvent.click(screen.getByRole('checkbox', { name: /^Cy/ }))
    await userEvent.click(btn)
    expect(await screen.findByText(/5 selected/)).toBeTruthy()
    expect(screen.getByText('1 player from December Cup is archived and was left out.')).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Next: teams' }))
    expect(screen.getByText('Team 1: Ann + Ben')).toBeTruthy()
    expect(screen.getByText('Team 2: Dee + Eve')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toContain('Cy needs a partner')
  })

  it('shows an error banner when loading the roster fails and keeps the checklist', async () => {
    routes['GET /players'] = [200, PLAYERS]
    routes['GET /tournaments'] = [200, [{ id: 5, name: 'December Cup' }]]
    routes['GET /tournaments/5'] = [500, { error: 'boom' }]
    setup()
    await toPlayers(false)
    await userEvent.click(await screen.findByRole('button', { name: /December Cup/ }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    await userEvent.click(screen.getByRole('checkbox', { name: /^Ann/ }))
    expect(screen.getByText(/1 selected/)).toBeTruthy()
  })
})
