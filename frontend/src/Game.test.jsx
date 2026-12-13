import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Game from './Game'

const PLAYERS = [
  { id: 1, name: 'Ann', rating: 1500, wins: 0, losses: 0, games_played: 0 },
  { id: 2, name: 'Ben', rating: 1500, wins: 0, losses: 0, games_played: 0 },
]

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let fetchMock
let postResponses

const callsOf = (method) => fetchMock.mock.calls.filter(([, init]) => init?.method === method)

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('foosball_write_token', 'tok')
  postResponses = []
  fetchMock = vi.fn(async (url, init = {}) => {
    const path = new URL(url).pathname.replace('/api', '')
    if (init.method === 'POST' && path === '/games') return postResponses.shift()
    if (init.method === 'DELETE' && path.startsWith('/games/')) return json(200, {})
    if (path === '/players') return json(200, PLAYERS)
    if (path === '/games') return json(200, [])
    return json(404, { error: 'unexpected ' + path })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function pick(team, name) {
  const input = screen.getByRole('combobox', { name: new RegExp(`^Team ${team} Player$`) })
  await userEvent.click(input)
  await userEvent.type(input, name)
  await userEvent.click(within(await screen.findByRole('listbox', { name: new RegExp(`^Team ${team} Player$`) })).getByRole('option', { name: new RegExp(name) }))
  return input
}

async function fillPlayers() {
  await screen.findByRole('combobox', { name: /^Team 1 Player$/ })
  return [await pick(1, 'Ann'), await pick(2, 'Ben')]
}

async function renderGame() {
  render(<MemoryRouter><Game /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Recent games' })
}

const record = () => userEvent.click(screen.getByRole('button', { name: 'Record game' }))

describe('Record a game', () => {
  it('has a score field per team and no winner choice', async () => {
    await renderGame()
    expect(screen.queryByRole('radio', { name: /winner/i })).toBeNull()
    expect(screen.queryByText('Winner')).toBeNull()
    expect(screen.getByLabelText('Team 1 score')).toBeTruthy()
    expect(screen.getByLabelText('Team 2 score')).toBeTruthy()
    await fillPlayers()
    expect(screen.getByLabelText('Ann score')).toBeTruthy()
    expect(screen.getByLabelText('Ben score')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record game' }).disabled).toBe(false)
  })

  it('asks for players and focuses the first empty picker', async () => {
    await renderGame()
    await record()
    expect((await screen.findByRole('alert')).textContent).toBe('Choose all players.')
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: /^Team 1 Player$/ }))
    expect(callsOf('POST')).toHaveLength(0)
  })

  it('focuses the second picker when only the first is filled', async () => {
    await renderGame()
    await pick(1, 'Ann')
    await record()
    expect((await screen.findByRole('alert')).textContent).toBe('Choose all players.')
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: /^Team 2 Player$/ }))
  })

  it('shows a score problem and focuses the offending field', async () => {
    await renderGame()
    await fillPlayers()
    await userEvent.type(screen.getByLabelText('Ann score'), '10')
    await record()
    expect((await screen.findByRole('alert')).textContent).toBe('Enter both scores.')
    expect(document.activeElement).toBe(screen.getByLabelText('Ben score'))

    await userEvent.type(screen.getByLabelText('Ben score'), '10')
    await record()
    expect((await screen.findByRole('alert')).textContent).toBe('Scores cannot be tied.')
    expect(document.activeElement).toBe(screen.getByLabelText('Ann score'))
    expect(callsOf('POST')).toHaveLength(0)
  })

  it('shows a preview once the scores are valid', async () => {
    await renderGame()
    await fillPlayers()
    await userEvent.type(screen.getByLabelText('Ann score'), '7')
    await userEvent.type(screen.getByLabelText('Ben score'), '10')
    expect(screen.getByText('Ben win 10–7')).toBeTruthy()
  })

  it('sends the entered scores when Enter is pressed in a score field', async () => {
    postResponses.push(json(201, { id: 5, game_type: 'singles', players: [] }))
    await renderGame()
    await fillPlayers()
    await userEvent.type(screen.getByLabelText('Ann score'), '7')
    await userEvent.type(screen.getByLabelText('Ben score'), '10{Enter}')

    await vi.waitFor(() => expect(callsOf('POST')).toHaveLength(1))
    const [, init] = callsOf('POST')[0]
    expect(init.headers.Authorization).toBe('Bearer tok')
    expect(JSON.parse(init.body)).toEqual({
      game_type: 'singles',
      teams: [{ player_ids: [1], score: 7 }, { player_ids: [2], score: 10 }],
    })
  })

  it('keeps the form filled and shows the server message when recording fails', async () => {
    postResponses.push(json(400, { error: 'player 2 is archived' }))
    await renderGame()
    const [first, second] = await fillPlayers()
    await userEvent.type(screen.getByLabelText('Ann score'), '10')
    await userEvent.type(screen.getByLabelText('Ben score'), '7')
    await record()

    expect((await screen.findByRole('alert')).textContent).toContain('player 2 is archived')
    expect(first.value).toBe('Ann')
    expect(second.value).toBe('Ben')
    expect(screen.getByLabelText('Ann score').value).toBe('10')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('clears the form, refetches history and shows a toast; Undo deletes the game', async () => {
    postResponses.push(json(201, { id: 5, game_type: 'singles', players: [] }))
    await renderGame()
    const [first, second] = await fillPlayers()
    await userEvent.type(screen.getByLabelText('Ann score'), '7')
    await userEvent.type(screen.getByLabelText('Ben score'), '10')
    const gamesFetches = () => fetchMock.mock.calls.filter(([u, i]) => (!i?.method || i.method === 'GET') && new URL(u).pathname.endsWith('/games')).length
    const before = gamesFetches()
    await record()

    const toast = await screen.findByRole('status')
    expect(toast.textContent).toContain('Ben beat Ann, 10–7.')
    await vi.waitFor(() => expect(first.value).toBe(''))
    expect(second.value).toBe('')
    expect(screen.getByLabelText('Team 1 score').value).toBe('')
    expect(gamesFetches()).toBeGreaterThan(before)
    expect(screen.queryByRole('alert')).toBeNull()

    const confirmSpy = vi.spyOn(window, 'confirm')
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }))
    await vi.waitFor(() => expect(callsOf('DELETE')).toHaveLength(1))
    expect(new URL(callsOf('DELETE')[0][0]).pathname).toBe('/api/games/5')
    expect(confirmSpy).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull())
  })
})
