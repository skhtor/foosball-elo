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

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('foosball_write_token', 'tok')
  postResponses = []
  fetchMock = vi.fn(async (url, init = {}) => {
    const path = new URL(url).pathname.replace('/api', '')
    if (init.method === 'POST' && path === '/games') return postResponses.shift()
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

async function fillPlayers() {
  const first = await screen.findByRole('combobox', { name: /^Team 1 Player$/ })
  await userEvent.click(first)
  await userEvent.type(first, 'Ann')
  await userEvent.click(within(await screen.findByRole('listbox', { name: /^Team 1 Player$/ })).getByRole('option', { name: /Ann/ }))
  const second = screen.getByRole('combobox', { name: /^Team 2 Player$/ })
  await userEvent.click(second)
  await userEvent.type(second, 'Ben')
  await userEvent.click(within(await screen.findByRole('listbox', { name: /^Team 2 Player$/ })).getByRole('option', { name: /Ben/ }))
  return [first, second]
}

describe('Game page', () => {
  it('keeps the form filled and shows the server message when recording fails', async () => {
    postResponses.push(json(400, { error: 'player 2 is archived' }))
    render(<MemoryRouter><Game /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Recent games' })
    const [first, second] = await fillPlayers()

    await userEvent.click(screen.getByRole('button', { name: 'Record game' }))

    expect((await screen.findByRole('alert')).textContent).toContain('player 2 is archived')
    expect(first.value).toBe('Ann')
    expect(second.value).toBe('Ben')
  })

  it('clears the form and shows no error after a successful record', async () => {
    postResponses.push(json(201, { id: 1, game_type: 'singles', players: [] }))
    render(<MemoryRouter><Game /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Recent games' })
    const [first, second] = await fillPlayers()

    await userEvent.click(screen.getByRole('button', { name: 'Record game' }))

    await vi.waitFor(() => expect(first.value).toBe(''))
    expect(second.value).toBe('')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('sends the write token with the new game', async () => {
    postResponses.push(json(201, { id: 1, game_type: 'singles', players: [] }))
    render(<MemoryRouter><Game /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Recent games' })
    await fillPlayers()
    await userEvent.click(screen.getByRole('button', { name: 'Record game' }))

    await vi.waitFor(() => {
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
      expect(post).toBeTruthy()
      expect(post[1].headers.Authorization).toBe('Bearer tok')
    })
  })
})
