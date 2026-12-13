import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ScoreForm from './ScoreForm'
import ResultDialog from './ResultDialog'
import { parseRequiredScores, scorePreview } from '../tournaments/scores'

afterEach(cleanup)

const sides = [{ label: '1 + 18' }, { label: '20 + 7' }]

describe('parseRequiredScores', () => {
  it.each([
    ['', '', 'Enter both scores.', 'a'],
    ['5', '', 'Enter both scores.', 'b'],
    ['', '5', 'Enter both scores.', 'a'],
    ['5', '5', 'Scores cannot be tied.', 'a'],
    ['-1', '5', 'Scores must be whole numbers, 0 or more.', 'a'],
    ['5', '2.5', 'Scores must be whole numbers, 0 or more.', 'b'],
    ['x', '5', 'Scores must be whole numbers, 0 or more.', 'a'],
  ])('rejects %j and %j', (a, b, error, field) => {
    expect(parseRequiredScores(a, b)).toEqual({ error, field })
  })

  it('accepts whole numbers with a higher side, with no upper limit', () => {
    expect(parseRequiredScores('10', '7')).toEqual({ scores: { score_a: 10, score_b: 7 } })
    expect(parseRequiredScores('0', '70')).toEqual({ scores: { score_a: 0, score_b: 70 } })
  })
})

describe('scorePreview', () => {
  it('names the winner once both scores are valid, otherwise says nothing', () => {
    expect(scorePreview('1 + 18', '20 + 7', '7', '10')).toBe('20 + 7 win 10–7')
    expect(scorePreview('1 + 18', '20 + 7', '7', '')).toBe('')
    expect(scorePreview('1 + 18', '20 + 7', '7', '7')).toBe('')
  })
})

describe('ScoreForm', () => {
  it('labels both fields with the team, keeps Save enabled, and shows no error up front', () => {
    render(<ScoreForm sides={sides} onSubmit={() => {}} />)
    expect(screen.getByLabelText('1 + 18 score').getAttribute('inputmode')).toBe('numeric')
    expect(screen.getByLabelText('20 + 7 score')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save result' }).disabled).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the error under the fields and focuses the field to fix, without calling save', async () => {
    const onSubmit = vi.fn()
    render(<ScoreForm sides={sides} onSubmit={onSubmit} />)
    await userEvent.type(screen.getByLabelText('1 + 18 score'), '10')
    await userEvent.click(screen.getByRole('button', { name: 'Save result' }))

    expect(screen.getByRole('alert').textContent).toBe('Enter both scores.')
    expect(document.activeElement).toBe(screen.getByLabelText('20 + 7 score'))
    expect(screen.getByLabelText('20 + 7 score').getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('previews the result, then submits both scores on Enter', async () => {
    const onSubmit = vi.fn()
    render(<ScoreForm sides={sides} onSubmit={onSubmit} />)
    await userEvent.type(screen.getByLabelText('1 + 18 score'), '7')
    await userEvent.type(screen.getByLabelText('20 + 7 score'), '10{Enter}')

    expect(screen.getByText('20 + 7 win 10–7')).toBeTruthy()
    expect(onSubmit).toHaveBeenCalledWith({ score_a: 7, score_b: 10 })
  })

  it('shows an error returned by the save call and a Saving label while busy', async () => {
    const onSubmit = vi.fn().mockResolvedValue('This match already has a result.')
    const { rerender } = render(<ScoreForm sides={sides} initial={[10, 7]} onSubmit={onSubmit} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save result' }))
    expect((await screen.findByRole('alert')).textContent).toBe('This match already has a result.')

    rerender(<ScoreForm sides={sides} initial={[10, 7]} onSubmit={onSubmit} busy />)
    expect(screen.getByRole('button', { name: 'Saving...' }).disabled).toBe(true)
  })
})

describe('ResultDialog', () => {
  it('opens empty for a new result, with Cancel but no Undo', () => {
    render(<ResultDialog title="Round 1, match 1" sides={sides} onClose={() => {}} onSave={() => {}} onUndo={() => {}} />)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByLabelText('1 + 18 score').value).toBe('')
    expect(screen.queryByRole('button', { name: 'Undo result' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Save result' })).toBeTruthy()
  })

  it('opens prefilled for a played game and offers Undo and Save changes', async () => {
    const onUndo = vi.fn()
    render(<ResultDialog title="Final" sides={sides} initial={[10, 7]} played onClose={() => {}} onSave={() => {}} onUndo={onUndo} />)
    expect(screen.getByLabelText('1 + 18 score').value).toBe('10')
    await userEvent.click(screen.getByRole('button', { name: 'Undo result' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy()
  })

  it('closes on Cancel', async () => {
    const onClose = vi.fn()
    render(<ResultDialog title="Final" sides={sides} onClose={onClose} onSave={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
  })
})
