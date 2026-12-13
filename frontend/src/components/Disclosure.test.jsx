import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Disclosure from './Disclosure'

afterEach(cleanup)

describe('Disclosure', () => {
  it('starts closed, opens and closes with its own state', async () => {
    render(<Disclosure summary="Show 3 more"><p>Hidden match</p></Disclosure>)
    const button = screen.getByRole('button', { name: 'Show 3 more' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('Hidden match', { selector: 'p' }).parentElement.hidden).toBe(true)

    await userEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Hidden match').parentElement.hidden).toBe(false)

    await userEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  it('can start open', () => {
    render(<Disclosure summary="Manage" defaultOpen><p>Archive</p></Disclosure>)
    expect(screen.getByRole('button', { name: 'Manage' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Archive').parentElement.hidden).toBe(false)
  })

  it('follows the open prop and reports toggles when controlled', async () => {
    const onToggle = vi.fn()
    const { rerender } = render(<Disclosure summary="Manage" open={false} onToggle={onToggle}><p>Archive</p></Disclosure>)
    const button = screen.getByRole('button', { name: 'Manage' })

    await userEvent.click(button)
    expect(onToggle).toHaveBeenCalledWith(true)
    expect(button.getAttribute('aria-expanded')).toBe('false') // parent has not changed the prop yet

    rerender(<Disclosure summary="Manage" open onToggle={onToggle}><p>Archive</p></Disclosure>)
    expect(button.getAttribute('aria-expanded')).toBe('true')
  })

  it('links the button to its panel', () => {
    render(<Disclosure summary="More" defaultOpen><p>Body</p></Disclosure>)
    const button = screen.getByRole('button', { name: 'More' })
    expect(document.getElementById(button.getAttribute('aria-controls')).contains(screen.getByText('Body'))).toBe(true)
  })
})
