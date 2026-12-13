import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TournamentPage from './TournamentPage'

const ENTRANTS = [
  { id: 1, seed: 1, name: 'Ann', players: [{ id: 101, name: 'Ann' }] },
  { id: 2, seed: 2, name: 'Ben', players: [{ id: 102, name: 'Ben' }] },
]

// Two matches ready (a round robin round), so the Next up match can change.
function twoReady(version) {
  const e = [1, 2, 3, 4].map((id) => ({ id, seed: id, name: `T${id}`, players: [{ id: 100 + id, name: `T${id}` }] }))
  const m = (id, slot, a, b, done) => ({ id, stage: 'round_robin', round: 1, slot, label: `Round 1, match ${slot + 1}`, entrant_a: a, entrant_b: b, winner: done ? a : null, bye: false, game_id: done ? id : null, score_a: done ? 10 : null, score_b: done ? 4 : null, score_recorded: Boolean(done), played_at: null })
  return {
    ...tournament(version), format: 'round_robin', stage: 'round_robin', entrant_count: 4, entrants: e,
    matches: [m(21, 0, 1, 2, version > 1), m(22, 1, 3, 4, false)],
    next_match_ids: version > 1 ? [22] : [21, 22],
  }
}

function tournament(version, name = 'Office Cup') {
  return {
    id: 7, name, game_type: 'singles', format: 'knockout', advance_count: null,
    stage: 'knockout', version, created_at: '2026-12-13T00:00:00Z', entrant_count: 2,
    finished: false, champion_entrant_id: null, champion_name: '',
    entrants: ENTRANTS,
    matches: [
      { id: 11, stage: 'knockout', round: 1, slot: 0, label: 'Final', entrant_a: 1, entrant_b: 2, winner: null, bye: false, game_id: null, score_a: null, score_b: null, score_recorded: false, played_at: null },
    ],
    standings: [], next_match_ids: [11], sits_out: [], knockout_preview: null,
  }
}

class MockEventSource {
  static instances = []
  constructor(url) {
    this.url = url
    this.closed = false
    this.listeners = {}
    MockEventSource.instances.push(this)
  }
  addEventListener(type, fn) {
    ;(this.listeners[type] ||= []).push(fn)
  }
  close() {
    this.closed = true
  }
  emit(type, data) {
    for (const fn of this.listeners[type] || []) fn(data === undefined ? {} : { data: JSON.stringify(data) })
  }
}

let current
let fetchMock

beforeEach(() => {
  MockEventSource.instances = []
  vi.stubGlobal('EventSource', MockEventSource)
  current = tournament(1)
  fetchMock = vi.fn(async (url, init = {}) => {
    const method = init.method || 'GET'
    if (method === 'GET' && url.endsWith('/tournaments/7')) {
      return new Response(JSON.stringify(current), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return new Response(JSON.stringify({ error: 'no mock' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  localStorage.setItem('foosball_write_token', 'tok')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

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

const gets = () => fetchMock.mock.calls.filter(([url, init = {}]) => (init.method || 'GET') === 'GET' && url.endsWith('/tournaments/7')).length

async function openLive(readOnly = false) {
  renderPage(readOnly)
  await screen.findByRole('heading', { name: 'Office Cup' })
  const es = MockEventSource.instances[0]
  act(() => es.emit('open'))
  return es
}

describe('live updates', () => {
  it('connects to the tournament events URL, also in the read-only build', async () => {
    const es = await openLive(true)
    expect(es.url).toMatch(/\/api\/tournaments\/7\/events$/)
    expect(MockEventSource.instances).toHaveLength(1)
  })

  it('refetches when a newer version arrives', async () => {
    const es = await openLive()
    expect(gets()).toBe(1)

    current = tournament(2, 'Renamed Cup')
    act(() => es.emit('changed', { tournament_id: 7, version: 2 }))

    expect(await screen.findByRole('heading', { name: 'Renamed Cup' })).toBeTruthy()
    expect(gets()).toBe(2)
  })

  it('does not refetch for an equal or older version', async () => {
    const es = await openLive()
    act(() => es.emit('changed', { tournament_id: 7, version: 1 }))
    act(() => es.emit('changed', { tournament_id: 7, version: 0 }))
    await act(async () => {})
    expect(gets()).toBe(1)
  })

  it('refetches after reconnecting', async () => {
    const es = await openLive()
    act(() => es.emit('error'))
    act(() => es.emit('open'))
    await act(async () => {})
    expect(gets()).toBe(2)
  })

  it('catches up when the event arrives before the first load finishes', async () => {
    let release
    const gate = new Promise((r) => { release = r })
    fetchMock.mockImplementationOnce(async () => {
      await gate
      return new Response(JSON.stringify(tournament(1)), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    renderPage()
    const es = MockEventSource.instances[0]
    current = tournament(3, 'Newer Cup')
    act(() => es.emit('changed', { tournament_id: 7, version: 3 }))
    // The first load answers with the old version, so the page must catch up.
    release()
    expect(await screen.findByRole('heading', { name: 'Newer Cup' })).toBeTruthy()
  })

  it('shows Live, then Reconnecting without clearing the page', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Office Cup' })
    const es = MockEventSource.instances[0]
    expect(screen.queryByText('Live')).toBeNull()

    act(() => es.emit('open'))
    expect(screen.getByText('Live')).toBeTruthy()

    act(() => es.emit('error'))
    expect(screen.getByText('Reconnecting...')).toBeTruthy()
    expect(screen.queryByText('Live')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Office Cup' })).toBeTruthy()

    act(() => es.emit('open'))
    expect(screen.getByText('Live')).toBeTruthy()
  })

  it('closes the event source on unmount', async () => {
    const { unmount } = renderPage()
    await screen.findByRole('heading', { name: 'Office Cup' })
    const es = MockEventSource.instances[0]
    expect(es.closed).toBe(false)
    unmount()
    expect(es.closed).toBe(true)
  })

  it('shows a deleted state with a link back to the list', async () => {
    const es = await openLive()
    act(() => es.emit('deleted', { tournament_id: 7, version: 0 }))

    expect(await screen.findByRole('heading', { name: 'This tournament was deleted' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Back to tournaments/ }).getAttribute('href')).toBe('/tournaments')
    expect(es.closed).toBe(true)
  })

  it('goes to the list, not the deleted state, when this page deletes the tournament', async () => {
    fetchMock.mockImplementation(async (url, init = {}) => {
      if (init.method === 'DELETE') {
        MockEventSource.instances[0].emit('deleted', { tournament_id: 7, version: 0 })
        return new Response(JSON.stringify({ message: 'ok' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(JSON.stringify(current), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    await openLive()
    await userEvent.click(screen.getByRole('button', { name: 'Manage tournament' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete tournament' }))
    const buttons = screen.getAllByRole('button', { name: 'Delete tournament' })
    await userEvent.click(buttons[buttons.length - 1])
    expect(await screen.findByText('List page')).toBeTruthy()
  })

  it('works without EventSource', async () => {
    vi.stubGlobal('EventSource', undefined)
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Office Cup' })).toBeTruthy()
    expect(screen.queryByText('Live')).toBeNull()
    expect(screen.queryByText('Reconnecting...')).toBeNull()
  })

  it('resets typed scores and says so when the Next up match changes', async () => {
    current = twoReady(1)
    const es = await openLive()
    const card = screen.getByRole('heading', { name: 'Next up' }).closest('section')
    await userEvent.type(within(card).getByLabelText('T1 score'), '10')
    expect(within(card).getByLabelText('T1 score').value).toBe('10')

    // Another device records match 21; match 22 is now next.
    current = twoReady(2)
    act(() => es.emit('changed', { tournament_id: 7, version: 2 }))

    expect(await within(card).findByLabelText('T3 score')).toBeTruthy()
    expect(within(card).getByLabelText('T3 score').value).toBe('')
    expect(within(card).getByLabelText('T4 score').value).toBe('')
    expect(within(card).getByText('Next match changed. Enter its score.')).toBeTruthy()
  })

  it('does not show the note when nothing was typed', async () => {
    current = twoReady(1)
    const es = await openLive()
    current = twoReady(2)
    act(() => es.emit('changed', { tournament_id: 7, version: 2 }))
    expect(await screen.findByLabelText('T3 score')).toBeTruthy()
    expect(screen.queryByText('Next match changed. Enter its score.')).toBeNull()
  })
})
