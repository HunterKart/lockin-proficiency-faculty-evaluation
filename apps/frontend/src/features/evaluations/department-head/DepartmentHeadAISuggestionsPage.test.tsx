import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import DepartmentHeadAISuggestionsPage from '@/features/evaluations/department-head/DepartmentHeadAISuggestionsPage'

describe('DepartmentHeadAISuggestionsPage', { timeout: 30_000 }, () => {
  it('renders the empty state with Department selected by default', () => {
    render(<DepartmentHeadAISuggestionsPage />)

    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'AI Suggestions', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Department' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('radio', { name: 'Current Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Generate Preview' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Preview Report' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Academic Year' })).not.toBeInTheDocument()
    expect(screen.getByText('No AI suggestions generated yet')).toBeInTheDocument()
    expect(screen.getByText('Preview-only AI suggestions')).toBeInTheDocument()
  })

  it('shows the subject filter only for self scope with Specific Period selected', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadAISuggestionsPage />)

    await user.click(screen.getByRole('radio', { name: 'My Result' }))
    await user.click(screen.getByRole('radio', { name: 'Specific Period' }))

    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Semester' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Department' }))

    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Semester' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
  })

  it('shows department-focused generated results for the default scope', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadAISuggestionsPage />)

    await user.click(screen.getByRole('button', { name: 'Generate Preview' }))

    expect(
      screen.getByRole('heading', { name: 'AI Evaluation Summary', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Preview Report' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Regenerate Preview' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Strengths', level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Growth Areas', level: 3 })).toBeInTheDocument()
  })

  it('shows self-focused generated results after switching to My Result', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadAISuggestionsPage />)

    await user.click(screen.getByRole('radio', { name: 'My Result' }))
    await user.click(screen.getByRole('button', { name: 'Generate Preview' }))

    expect(
      screen.getByRole('heading', { name: 'Your AI Evaluation Summary', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Your Strengths', level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Your Growth Areas', level: 3 })).toBeInTheDocument()
  })
})
