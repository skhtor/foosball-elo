import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import PlayerPicker from './PlayerPicker'

const PLAYERS = [
  { id: 1, name: 'Ann Lee', rating: 1525 },
  { id: 2, name: 'Ben Ortiz', rating: 1417 },
  { id: 3, name: 'Hana Ito', rating: 1551 },
]

function Harness({ exclude = [], onChange = () => {} }) {
  const [value, setValue] = useState(null)
  return (
    <PlayerPicker
      label="Player"
      context="Team 1"
      players={PLAYERS}
      value={value}
      exclude={exclude}
      onChange={(id) => { setValue(id); onChange(id) }}
    />
  )
}

afterEach(cleanup)

describe('PlayerPicker', () => {
  it('has a visible label, with the team read out for screen readers', () => {
    render(<Harness />)
    expect(screen.getByRole('combobox', { name: 'Team 1 Player' })).toBeTruthy()
    expect(screen.getByText('Player').tagName).toBe('LABEL')
  })

  it('filters as you type and picks with the keyboard', async () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    const input = screen.getByRole('combobox')
    await userEvent.click(input)
    await userEvent.type(input, 'o')
    const list = screen.getByRole('listbox')
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['Ben Ortiz1417', 'Hana Ito1551'])

    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith(3)
    expect(input.value).toBe('Hana Ito')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('leaves out players already picked elsewhere', async () => {
    render(<Harness exclude={[1]} />)
    await userEvent.click(screen.getByRole('combobox'))
    const names = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent)
    expect(names.some((n) => n.startsWith('Ann'))).toBe(false)
  })

  it('says when nothing matches and closes on Escape', async () => {
    render(<Harness />)
    const input = screen.getByRole('combobox')
    await userEvent.click(input)
    await userEvent.type(input, 'zzz')
    expect(screen.getByText('No players match.')).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.getAttribute('aria-expanded')).toBe('false')
  })

  it('clears the value when the text is erased', async () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    const input = screen.getByRole('combobox')
    await userEvent.click(input)
    await userEvent.type(input, 'Ann')
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenLastCalledWith(1)
    await userEvent.click(input)
    await userEvent.type(input, 'x')
    await userEvent.clear(input)
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
})
