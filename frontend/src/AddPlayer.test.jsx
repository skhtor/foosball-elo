import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AddPlayer from './AddPlayer'

const PLAYERS = [{ id: 1, name: 'Ann', rating: 1500, wins: 0, losses: 0, games_played: 0, archived_at: null }]

let fetchMock

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('foosball_write_token', 'tok')
  fetchMock = vi.fn(async (url, init = {}) => {
    const body = (init.method || 'GET') === 'GET' ? PLAYERS : { message: 'Player updated' }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const puts = () => fetchMock.mock.calls.filter(([, init = {}]) => init.method === 'PUT')

describe('renaming a player', () => {
  // Regression: clicking Rename used to submit the rename form at once, because
  // React reused the clicked button as the Save (submit) button.
  it('opens the name field and keeps it open', async () => {
    render(<MemoryRouter><AddPlayer /></MemoryRouter>)
    const renameButton = await screen.findByRole('button', { name: 'Rename' })
    await userEvent.click(renameButton)

    // A real browser submits a form when the clicked element has become a submit
    // button by the time the click finishes. jsdom doesn't, so check the cause:
    // the button that was clicked must not have turned into the Save button.
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).not.toBe(renameButton)
    expect(renameButton.getAttribute('type')).not.toBe('submit')

    const input = screen.getByLabelText('New name for Ann')
    expect(input.value).toBe('Ann')
    expect(document.activeElement).toBe(input)
    expect(puts()).toHaveLength(0)
  })

  it('saves the new name on Save or Enter, and Cancel saves nothing', async () => {
    render(<MemoryRouter><AddPlayer /></MemoryRouter>)

    await userEvent.click(await screen.findByRole('button', { name: 'Rename' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('New name for Ann')).toBeNull()
    expect(puts()).toHaveLength(0)

    await userEvent.click(screen.getByRole('button', { name: 'Rename' }))
    const input = screen.getByLabelText('New name for Ann')
    await userEvent.clear(input)
    await userEvent.type(input, 'Annie{Enter}')
    expect(puts()).toHaveLength(1)
    expect(JSON.parse(puts()[0][1].body)).toEqual({ name: 'Annie' })

    await userEvent.click(await screen.findByRole('button', { name: 'Rename' }))
    await userEvent.clear(screen.getByLabelText('New name for Ann'))
    await userEvent.type(screen.getByLabelText('New name for Ann'), 'Ann B')
    await userEvent.click(within(screen.getByRole('row', { name: /Ann/ })).getByRole('button', { name: 'Save' }))
    expect(puts()).toHaveLength(2)
    expect(JSON.parse(puts()[1][1].body)).toEqual({ name: 'Ann B' })
  })
})
