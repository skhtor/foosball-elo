import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ErrorBanner from './ErrorBanner'
import UnlockDialog from './UnlockDialog'
import { cancelUnlock, getToken, requestUnlock } from '../api'

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  cancelUnlock() // release any request a test left waiting
})

describe('ErrorBanner', () => {
  it('renders nothing without a message', () => {
    const { container } = render(<ErrorBanner message="" />)
    expect(container.firstChild).toBeNull()
  })

  it('announces the message and offers retry and dismiss', async () => {
    const onRetry = vi.fn()
    const onDismiss = vi.fn()
    render(<ErrorBanner message="Cannot reach the server." onRetry={onRetry} onDismiss={onDismiss} />)

    expect(screen.getByRole('alert').textContent).toContain('Cannot reach the server.')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})

describe('UnlockDialog', () => {
  it('stays hidden until a write needs the token', () => {
    render(<UnlockDialog />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens with a labelled field, saves the token and resumes the waiting request', async () => {
    render(<UnlockDialog />)
    let resumed = false
    act(() => {
      requestUnlock('missing').then(() => { resumed = true })
    })

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeTruthy()
    const input = screen.getByLabelText('Write token')
    expect(document.activeElement).toBe(input)

    await userEvent.type(input, ' secret ')
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }))

    expect(getToken()).toBe('secret')
    await vi.waitFor(() => expect(resumed).toBe(true))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('tells the user when the last token was rejected', async () => {
    render(<UnlockDialog />)
    act(() => {
      requestUnlock('rejected').catch(() => {})
    })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/didn't work/)
  })

  it('does not save an empty token', async () => {
    render(<UnlockDialog />)
    act(() => {
      requestUnlock('missing').catch(() => {})
    })
    await screen.findByRole('dialog')
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(getToken()).toBeNull()
    expect(screen.queryByRole('dialog')).not.toBeNull()
  })

  it('cancels the waiting request on Cancel and on Escape', async () => {
    render(<UnlockDialog />)

    let rejected = null
    act(() => {
      requestUnlock('missing').catch((e) => { rejected = e })
    })
    await screen.findByRole('dialog')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await vi.waitFor(() => expect(rejected?.status).toBe(401))
    expect(screen.queryByRole('dialog')).toBeNull()

    rejected = null
    act(() => {
      requestUnlock('missing').catch((e) => { rejected = e })
    })
    const input = await screen.findByLabelText('Write token')
    await userEvent.type(input, '{Escape}')
    await vi.waitFor(() => expect(rejected?.status).toBe(401))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
