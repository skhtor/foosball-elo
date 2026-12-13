import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import GameHistory from './GameHistory'

const PLAYERS = [{ id: 1, name: 'Ann' }, { id: 2, name: 'Ben' }]

function gp(id, name, team, score) {
  return { player_id: id, player_name: name, team, score, rating_before: 1500, rating_after: team === 1 ? 1510 : 1490 }
}

const SCORED = { id: 11, game_type: 'singles', played_at: '2026-01-05T10:00:00Z', score_recorded: true, players: [gp(1, 'Ann', 1, 10), gp(2, 'Ben', 2, 7)] }
const LEGACY = { id: 12, game_type: 'singles', played_at: '2026-01-04T10:00:00Z', score_recorded: false, players: [gp(1, 'Ann', 1, 10), gp(2, 'Ben', 2, 0)] }
const TOURNEY = { id: 13, tournament_id: 3, game_type: 'singles', played_at: '2026-01-03T10:00:00Z', score_recorded: true, players: [gp(1, 'Ann', 1, 10), gp(2, 'Ben', 2, 4)] }

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let fetchMock
let games
let writeResponse

const callsOf = (method) => fetchMock.mock.calls.filter(([, init]) => init?.method === method)

beforeEach(() => {
  localStorage.setItem('foosball_write_token', 'tok')
  games = [SCORED, LEGACY, TOURNEY]
  writeResponse = null
  fetchMock = vi.fn(async (url, init = {}) => {
    const path = new URL(url).pathname.replace('/api', '')
    if (init.method === 'PUT' || init.method === 'DELETE') return writeResponse || json(200, {})
    if (path === '/games') return json(200, games)
    return json(404, { error: 'unexpected ' + path })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function renderHistory() {
  render(<MemoryRouter><GameHistory players={PLAYERS} error="" refreshKey={0} onError={() => {}} /></MemoryRouter>)
  await screen.findAllByRole('listitem')
}

const rows = () => screen.getAllByRole('listitem')

describe('Game history', () => {
  it('shows the score for a game with a recorded score and only Won for a legacy game', async () => {
    await renderHistory()
    const [scored, legacy] = rows()
    expect(scored.textContent).toContain('10–7')
    expect(scored.textContent).toContain('✓ Won')
    expect(legacy.textContent).toContain('✓ Won')
    expect(legacy.textContent).not.toMatch(/\d+–\d+/)
  })

  it('has no Edit or Undo on a tournament game', async () => {
    await renderHistory()
    const tourney = rows()[2]
    expect(within(tourney).getByText('Tournament')).toBeTruthy()
    expect(within(tourney).queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(within(tourney).queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('opens the result dialog prefilled and saves both scores', async () => {
    await renderHistory()
    await userEvent.click(within(rows()[0]).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    const ann = within(dialog).getByLabelText('Ann score')
    const ben = within(dialog).getByLabelText('Ben score')
    expect(ann.value).toBe('10')
    expect(ben.value).toBe('7')

    await userEvent.clear(ben)
    await userEvent.type(ben, '8')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await vi.waitFor(() => expect(callsOf('PUT')).toHaveLength(1))
    const [url, init] = callsOf('PUT')[0]
    expect(new URL(url).pathname).toBe('/api/games/11')
    expect(JSON.parse(init.body)).toEqual({ team1_score: 10, team2_score: 8 })
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('opens empty for a legacy game so a score can be added', async () => {
    await renderHistory()
    await userEvent.click(within(rows()[1]).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Ann score').value).toBe('')
    expect(within(dialog).getByLabelText('Ben score').value).toBe('')
    await userEvent.type(within(dialog).getByLabelText('Ann score'), '10')
    await userEvent.type(within(dialog).getByLabelText('Ben score'), '3')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await vi.waitFor(() => expect(callsOf('PUT')).toHaveLength(1))
    expect(JSON.parse(callsOf('PUT')[0][1].body)).toEqual({ team1_score: 10, team2_score: 3 })
  })

  it('shows an API error inside the dialog and keeps it open', async () => {
    writeResponse = json(400, { error: 'enter both scores' })
    await renderHistory()
    await userEvent.click(within(rows()[0]).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect((await within(dialog).findByRole('alert')).textContent).toContain('enter both scores')
  })

  it('asks in a dialog before undoing from the row, then deletes', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm')
    await renderHistory()
    await userEvent.click(within(rows()[0]).getByRole('button', { name: 'Undo' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog.textContent).toContain('Ratings are recalculated as if it never happened.')
    expect(callsOf('DELETE')).toHaveLength(0)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Undo game' }))
    await vi.waitFor(() => expect(callsOf('DELETE')).toHaveLength(1))
    expect(new URL(callsOf('DELETE')[0][0]).pathname).toBe('/api/games/11')
    expect(confirmSpy).not.toHaveBeenCalled()
  })

  it('does not delete when the confirmation is cancelled', async () => {
    await renderHistory()
    await userEvent.click(within(rows()[0]).getByRole('button', { name: 'Undo' }))
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep game' }))
    expect(callsOf('DELETE')).toHaveLength(0)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('routes Undo result in the edit dialog through the confirmation', async () => {
    await renderHistory()
    await userEvent.click(within(rows()[0]).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Undo result' }))
    const confirm = await screen.findByRole('alertdialog')
    await userEvent.click(within(confirm).getByRole('button', { name: 'Undo game' }))
    await vi.waitFor(() => expect(callsOf('DELETE')).toHaveLength(1))
  })
})
