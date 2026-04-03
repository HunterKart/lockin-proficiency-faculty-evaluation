import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/echarts/runtime', () => ({
  default: ({
    option,
  }: {
    option: {
      aria?: { description?: string }
    }
  }) => <div aria-label={option.aria?.description ?? 'chart'} data-testid="echarts-surface" />,
}))

import FacultyEvaluationResultsDashboard from '@/features/evaluations/faculty/FacultyEvaluationResultsDashboard'

describe('FacultyEvaluationResultsDashboard', { timeout: 30_000 }, () => {
  it('renders the summary page with a compact filter bar and no extra period mode heading', () => {
    render(<FacultyEvaluationResultsDashboard />)

    expect(
      screen.getByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Period Mode')).not.toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Period Mode' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Current Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Semester' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeDisabled()
    expect(screen.getByText('Overall Evaluation Score')).toBeInTheDocument()
    expect(screen.getByText('Response Count')).toBeInTheDocument()
    expect(
      screen.queryByText(/Improved from the previous evaluation cycle/i),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(/Student submissions included in this dashboard view/i),
    ).not.toBeInTheDocument()
  })

  it('enables the restored filters when Select Period is chosen', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FacultyEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))

    expect(screen.getByRole('radio', { name: 'Select Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Semester' })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Period' })).not.toBeDisabled()
  })

  it('keeps strengths and feedback cloud inside one divided panel and uses blue for neutral feedback', () => {
    render(<FacultyEvaluationResultsDashboard />)

    expect(
      screen.getByRole('heading', { name: 'Strength & Concerns', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Feedback Cloud', level: 3 })).toBeInTheDocument()
    expect(screen.getByTestId('insights-divider')).toBeInTheDocument()

    const neutralLegend = screen.getByTestId('feedback-neutral-legend')
    const swatch = neutralLegend.querySelector('[aria-hidden="true"]')

    expect(swatch).toHaveClass('bg-sky-500')
  })

  it('switches the analytics heading when the chart tab changes', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FacultyEvaluationResultsDashboard />)

    expect(
      screen.getByRole('heading', { name: 'Performance Trends', level: 3 }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: /Sentiment Breakdown/i }))

    expect(
      screen.getByRole('heading', { name: 'Sentiment Distribution', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.queryAllByTestId('echarts-surface')).toHaveLength(0)
    expect(screen.getByLabelText(/sentiment breakdown fallback/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/word cloud showing overall feedback themes/i)).toBeInTheDocument()
  })
})
