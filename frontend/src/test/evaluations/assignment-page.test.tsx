import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import AssignmentPage from '@/features/evaluations/admin/AssignmentPage'
import { renderWithQueryClient } from '@/test/utils'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useBlocker: () => ({
      status: 'unblocked',
      proceed: vi.fn(),
      reset: vi.fn(),
    }),
  }
})

function formatInputDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

describe('AssignmentPage (frontend preview mode)', () => {
  it('shows preview messaging while keeping assignment controls enabled', async () => {
    renderWithQueryClient(<AssignmentPage />)

    expect(
      await screen.findByText(/evaluation assignment frontend preview mode/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/backend logic is disabled while the module is being rebuilt/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /new assignment/i })).toBeEnabled()
  })

  it('opens the composer from new assignment', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    const newAssignmentButton = await screen.findByRole('button', { name: /new assignment/i })
    await user.click(newAssignmentButton)

    expect(
      await screen.findByRole('dialog', { name: /create new assignment/i }),
    ).toBeInTheDocument()
  })

  it('schedules a period with local preview state', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    await user.click(await screen.findByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', { name: /create new assignment/i })
    const composer = within(composerDialog)

    await user.selectOptions(composer.getByLabelText(/academic year/i), '1')
    await user.selectOptions(composer.getByLabelText(/semester/i), '1')
    await user.selectOptions(composer.getByLabelText(/modality/i), '1')

    const startDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    const endDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)

    await user.clear(composer.getByLabelText(/start date/i))
    await user.type(composer.getByLabelText(/start date/i), formatInputDate(startDate))
    await user.clear(composer.getByLabelText(/start time/i))
    await user.type(composer.getByLabelText(/start time/i), '09:00')
    await user.clear(composer.getByLabelText(/end date/i))
    await user.type(composer.getByLabelText(/end date/i), formatInputDate(endDate))
    await user.clear(composer.getByLabelText(/end time/i))
    await user.type(composer.getByLabelText(/end time/i), '10:00')

    await user.selectOptions(composer.getByLabelText(/student evaluators/i), '1')
    await user.selectOptions(composer.getByLabelText(/department head evaluators/i), '2')
    await user.click(composer.getByRole('button', { name: /schedule assignment/i }))

    const summaryDialog = await screen.findByRole('dialog', { name: /confirm evaluation period/i })
    const summary = within(summaryDialog)
    await user.type(summary.getByPlaceholderText(/enter confirmation phrase/i), 'SCHEDULE')
    await user.click(summary.getByRole('button', { name: /confirm & schedule/i }))

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /confirm evaluation period/i }),
      ).not.toBeInTheDocument()
    })

    expect(await screen.findByText(/ay 2024 - 2025 · 1st semester/i)).toBeInTheDocument()
    expect(screen.queryByText(/unable to load assignments/i)).not.toBeInTheDocument()
  })
})
