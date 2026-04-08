import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}))

import { toast } from 'sonner'

import FlaggedEvaluationsPage from '@/features/evaluations/admin/FlaggedEvaluationsPage'

describe('FlaggedEvaluationsPage', { timeout: 30_000 }, () => {
  it('renders the flagged evaluations dashboard and table records', async () => {
    vi.useFakeTimers()

    render(<FlaggedEvaluationsPage />)

    expect(
      screen.getByRole('heading', { name: 'Flagged Evaluations', level: 2 }),
    ).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400)
    })

    expect(screen.getByText('Total Flagged')).toBeInTheDocument()
    expect(screen.getByText('MATH101')).toBeInTheDocument()
  })

  it('opens the details modal when a table row is selected', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FlaggedEvaluationsPage />)

    await user.click(await screen.findByText('MATH101', {}, { timeout: 5_000 }))

    expect(
      await screen.findByRole('heading', { name: 'Flagged Evaluation Details' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Evaluation Metadata')).toBeInTheDocument()
    expect(screen.getByText('Flags Detected')).toBeInTheDocument()
  })

  it('shows only risk and status filters', async () => {
    render(<FlaggedEvaluationsPage />)

    await screen.findByText('Total Flagged')

    expect(screen.getByRole('textbox', { name: /Search flagged evaluations/i })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Risk/i })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Status/i })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Evaluator/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /College.*Department/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Academic Period/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Flag Type/i })).not.toBeInTheDocument()
  })

  it('submits a resolution with required notes', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FlaggedEvaluationsPage />)

    await user.click(await screen.findByText('MATH101', {}, { timeout: 5_000 }))
    await user.click(await screen.findByRole('button', { name: 'Resolve Flag' }))

    fireEvent.change(await screen.findByLabelText(/Decision Notes/i), {
      target: { value: 'Submitted for additional verification and documentation.' },
    })
    await user.click(screen.getByRole('button', { name: 'Submit Resolution' }))

    await waitFor(() => {
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Resolution submitted successfully.')
    })
  }, 30_000)
})
