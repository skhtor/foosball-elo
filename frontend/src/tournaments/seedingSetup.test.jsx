import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import NewTournament from './NewTournament'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let routes
let fetchMock
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('foosball_write_token', 'tok')
  routes = {
    'GET /players': [200, PLAYERS],
    'GET /tournaments': [200, []],
    'POST /tournaments': [201, { id: 9 }],
  }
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

// Rating order is the list order: Ann first, Hal last.
const PLAYERS = ['Ann', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal'].map((name, i) => ({ id: i + 1, name, rating: 1600 - i * 10 }))

async function toSeeding(names) {
  render(
    <MemoryRouter initialEntries={['/tournaments/new']}>
      <Routes>
        <Route path="/tournaments/new" element={<NewTournament />} />
        <Route path="/tournaments/:id" element={<p>Created page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await userEvent.click(screen.getByLabelText('Rotating partners'))
  await userEvent.click(screen.getByRole('button', { name: 'Next: players' }))
  await screen.findByRole('checkbox', { name: /^Ann/ })
  await select(names)
}
const select = async (names) => {
  for (const n of names) await userEvent.click(screen.getByRole('checkbox', { name: new RegExp(`^${n}`) }))
}
const seeding = () => screen.getByRole('region', { name: 'Seeding' })
const order = () => within(seeding()).getAllByRole('listitem').map((li) => li.querySelector('.seed-name').textContent)
const move = (name, dir) => userEvent.click(within(seeding()).getByRole('button', { name: `Move ${name} ${dir}` }))
const created = () => JSON.parse(fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')[1].body)

describe('seeding list', () => {
  it('appears from 4 players, in rating order, with rank and rating', async () => {
    await toSeeding(['Cy', 'Ann', 'Dee'])
    expect(screen.queryByRole('region', { name: 'Seeding' })).toBeNull()
    await select(['Ben'])
    expect(order()).toEqual(['Ann', 'Ben', 'Cy', 'Dee'])
    const first = within(seeding()).getAllByRole('listitem')[0]
    expect(first.textContent).toContain('1')
    expect(first.textContent).toContain('1600')
  })

  it('moves a player with the buttons and announces the new seed', async () => {
    await toSeeding(['Ann', 'Ben', 'Cy', 'Dee'])
    await move('Dee', 'up')
    expect(order()).toEqual(['Ann', 'Ben', 'Dee', 'Cy'])
    expect(within(seeding()).getByRole('status').textContent).toBe('Dee is now seed 3')
    await move('Ann', 'down')
    expect(order()).toEqual(['Ben', 'Ann', 'Dee', 'Cy'])
    expect(within(seeding()).getByRole('status').textContent).toBe('Ann is now seed 2')
  })

  it('disables Move up on the first row and Move down on the last, with 44px targets', async () => {
    await toSeeding(['Ann', 'Ben', 'Cy', 'Dee'])
    expect(within(seeding()).getByRole('button', { name: 'Move Ann up' }).disabled).toBe(true)
    expect(within(seeding()).getByRole('button', { name: 'Move Ann down' }).disabled).toBe(false)
    expect(within(seeding()).getByRole('button', { name: 'Move Dee down' }).disabled).toBe(true)
    expect(within(seeding()).getByRole('button', { name: 'Move Dee up' }).disabled).toBe(false)
    for (const b of within(seeding()).getAllByRole('button')) expect(b.getAttribute('type')).toBe('button')
  })

  it('tags players who are away from their rating rank, in text', async () => {
    await toSeeding(['Ann', 'Ben', 'Cy', 'Dee'])
    expect(seeding().textContent).not.toMatch(/moved/)
    await move('Dee', 'up')
    await move('Dee', 'up')
    await move('Dee', 'up')
    const rows = within(seeding()).getAllByRole('listitem')
    expect(rows[0].textContent).toContain('moved up 3')
    expect(rows[1].textContent).toContain('moved down 1')
    expect(rows[3].textContent).toContain('moved down 1')
  })

  it('resets to the rating order, and the button is only enabled when the order differs', async () => {
    await toSeeding(['Ann', 'Ben', 'Cy', 'Dee'])
    const reset = within(seeding()).getByRole('button', { name: 'Reset to rating order' })
    expect(reset.disabled).toBe(true)
    await move('Cy', 'up')
    expect(reset.disabled).toBe(false)
    await userEvent.click(reset)
    expect(order()).toEqual(['Ann', 'Ben', 'Cy', 'Dee'])
    expect(reset.disabled).toBe(true)
    // moving back to the rating order by hand also disables it
    await move('Cy', 'up')
    await move('Cy', 'down')
    expect(reset.disabled).toBe(true)
  })

  it('explains round 1 for 8 players', async () => {
    await toSeeding(PLAYERS.map((p) => p.name))
    expect(within(seeding()).getByText('Round 1 pairs seeds in blocks of 4: 1+4 v 2+3, 5+8 v 6+7.')).toBeTruthy()
  })

  it('names the seeds that sit out when the count is uneven', async () => {
    await toSeeding(PLAYERS.slice(0, 6).map((p) => p.name))
    expect(
      within(seeding()).getByText('Round 1 pairs seeds in blocks of 4: 1+4 v 2+3. Seeds 5 and 6 sit out round 1.'),
    ).toBeTruthy()
  })
})

describe('selection changes', () => {
  it('keeps a manual order, appends new players after it, and drops removed ones', async () => {
    await toSeeding(['Ann', 'Ben', 'Cy', 'Dee'])
    await move('Dee', 'up')
    await move('Dee', 'up')
    await move('Dee', 'up') // Dee, Ann, Ben, Cy
    await select(['Gus', 'Eve']) // added one at a time: in the order picked
    expect(order()).toEqual(['Dee', 'Ann', 'Ben', 'Cy', 'Gus', 'Eve'])
    await select(['Ann']) // deselect
    expect(order()).toEqual(['Dee', 'Ben', 'Cy', 'Gus', 'Eve'])
    await select(['Ann']) // back, as a new player at the end
    expect(order()).toEqual(['Dee', 'Ben', 'Cy', 'Gus', 'Eve', 'Ann'])
  })

  it('puts players added together (Select all) after the manual order, in rating order', async () => {
    await toSeeding(['Ann', 'Ben', 'Cy', 'Dee'])
    await move('Dee', 'up')
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }))
    expect(order()).toEqual(['Ann', 'Ben', 'Dee', 'Cy', 'Eve', 'Fay', 'Gus', 'Hal'])
  })

  it('follows the rating order while nothing was moved', async () => {
    await toSeeding(['Dee', 'Cy', 'Ben', 'Ann'])
    await select(['Eve'])
    expect(order()).toEqual(['Ann', 'Ben', 'Cy', 'Dee', 'Eve'])
  })
})

describe('create call', () => {
  it('sends players in seed order with seeding manual after a move', async () => {
    await toSeeding(['Ann', 'Ben', 'Cy', 'Dee'])
    await move('Dee', 'up')
    await userEvent.click(screen.getByRole('button', { name: 'Create tournament' }))
    expect(await screen.findByText('Created page')).toBeTruthy()
    const body = created()
    expect(body.players).toEqual([1, 2, 4, 3])
    expect(body.seeding).toBe('manual')
  })

  it('omits seeding when the order was not changed, or was put back', async () => {
    await toSeeding(['Dee', 'Ben', 'Ann', 'Cy'])
    await userEvent.click(screen.getByRole('button', { name: 'Create tournament' }))
    await screen.findByText('Created page')
    const body = created()
    expect(body.players).toEqual([1, 2, 3, 4])
    expect('seeding' in body).toBe(false)
  })

  it('omits seeding after a reset', async () => {
    await toSeeding(['Ann', 'Ben', 'Cy', 'Dee'])
    await move('Dee', 'up')
    await userEvent.click(screen.getByRole('button', { name: 'Reset to rating order' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create tournament' }))
    await screen.findByText('Created page')
    expect('seeding' in created()).toBe(false)
  })
})
