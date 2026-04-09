import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import FacultyAISuggestionsPage from '@/features/evaluations/faculty/FacultyAISuggestionsPage'

describe('FacultyAISuggestionsPage', () => {
  it('renders the empty state before suggestions are generated', () => {
    render(<FacultyAISuggestionsPage />)

    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'AI Suggestions', level: 2 })).toBeInTheDocument()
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

  it('shows period filters including subject when Specific Period is selected', async () => {
    const user = userEvent.setup()

    render(<FacultyAISuggestionsPage />)

    await user.click(screen.getByRole('radio', { name: 'Specific Period' }))

    expect(screen.getByRole('radio', { name: 'Specific Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Semester' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
  })

  it('replaces the empty state with generated results and report actions', async () => {
    const user = userEvent.setup()

    render(<FacultyAISuggestionsPage />)

    await user.click(screen.getByRole('button', { name: 'Generate Preview' }))

    expect(
      screen.getByRole('heading', { name: 'Your AI Evaluation Summary', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Preview Report' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Regenerate Preview' })).toBeInTheDocument()
    expect(screen.getByText('AI Confidence Meter')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Actionable Suggestions', level: 3 }),
    ).toBeInTheDocument()
  })
})
