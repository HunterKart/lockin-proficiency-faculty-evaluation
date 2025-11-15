import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import AssignmentPage from '@/features/evaluations/admin/AssignmentPage'
import { renderWithQueryClient } from '@/test/utils'

async function fillBaseForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/school term/i), '3025')
  const startInput = screen.getByLabelText(/start date/i)
  await user.type(startInput, '2025-11-19T08:00')
  const endInput = screen.getByLabelText(/end date/i)
  await user.type(endInput, '2025-11-26T08:00')
}

describe('AssignmentPage', () => {
  it('lists existing periods and allows cancellation', async () => {
    renderWithQueryClient(<AssignmentPage />)
    await waitFor(() => expect(screen.getByText(/ay 2025 - 2026/i)).toBeInTheDocument())

    const cancelButton = screen.getByRole('button', { name: /cancel/i })
    await userEvent.click(cancelButton)

    await waitFor(() =>
      expect(screen.getByText(/no evaluation periods have been scheduled/i)).toBeInTheDocument(),
    )
  })

  it('shows mismatch confirmation before summary', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    await fillBaseForm(user)

    const studentSelect = screen.getByLabelText(/student evaluators/i)
    await user.selectOptions(studentSelect, '2')
    const departmentSelect = screen.getByLabelText(/department head evaluators/i)
    await user.selectOptions(departmentSelect, '2')

    await user.click(screen.getByRole('button', { name: /review & schedule/i }))

    await waitFor(() => expect(screen.getByText(/confirm template mismatch/i)).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /allow mismatch/i }))
    await waitFor(() => expect(screen.getByText(/confirm evaluation period/i)).toBeInTheDocument())
  })

  it('creates a new period after confirming the summary', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    await fillBaseForm(user)
    const studentSelect = screen.getByLabelText(/student evaluators/i)
    await user.selectOptions(studentSelect, '1')
    await user.click(screen.getByRole('button', { name: /review & schedule/i }))

    await waitFor(() => expect(screen.getByText(/confirm evaluation period/i)).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /confirm & schedule/i }))

    await waitFor(() => expect(screen.getByText(/Term 3025/i)).toBeInTheDocument())
  })
})
