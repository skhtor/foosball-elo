import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Navigation from './Navigation'

afterEach(cleanup)

describe('Navigation', () => {
  it('shows the app name linking home', () => {
    render(<MemoryRouter><Navigation /></MemoryRouter>)
    const brand = screen.getByRole('link', { name: 'Lorenzo Cup' })
    expect(brand.getAttribute('href')).toBe('/')
  })

  it('marks the current page', () => {
    render(<MemoryRouter initialEntries={['/tournaments']}><Navigation /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'Tournaments' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Leaderboard' }).getAttribute('aria-current')).toBeNull()
  })
})
