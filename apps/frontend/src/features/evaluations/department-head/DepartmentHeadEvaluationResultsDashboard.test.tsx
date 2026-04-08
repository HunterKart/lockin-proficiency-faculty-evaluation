import { render, screen, waitFor } from '@testing-library/react'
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

import DepartmentHeadEvaluationResultsDashboard from '@/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard'

describe('DepartmentHeadEvaluationResultsDashboard', { timeout: 30_000 }, () => {
  it('defaults to the department scope with current-period filters locked', () => {
    render(<DepartmentHeadEvaluationResultsDashboard />)

    expect(
      screen.getByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Department' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('radio', { name: 'Current Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByText('Overall Department Rating')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Department Performance Trends', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Semester' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeDisabled()
  })

  it('switches to self scope and updates dashboard copy accordingly', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Self' }))

    expect(screen.getByRole('radio', { name: 'Self' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Overall Evaluation Score')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Performance Trends', level: 3 }),
    ).toBeInTheDocument()
  })

  it('enables the filters when Select Period is chosen', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))

    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Select Period' })).toHaveAttribute(
        'aria-checked',
        'true',
      )
      expect(screen.getByRole('combobox', { name: 'Academic Year' })).not.toBeDisabled()
      expect(screen.getByRole('combobox', { name: 'Semester' })).not.toBeDisabled()
      expect(screen.getByRole('combobox', { name: 'Period' })).not.toBeDisabled()
    })
  })

  it('switches the analytics title for the department sentiment view and keeps neutral blue', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadEvaluationResultsDashboard />)

    await user.click(screen.getByRole('tab', { name: /Sentiment Breakdown/i }))

    expect(
      await screen.findByRole('heading', { name: 'Department Sentiment Distribution', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.queryAllByTestId('echarts-surface')).toHaveLength(0)
    expect(await screen.findByLabelText(/sentiment breakdown fallback/i)).toBeInTheDocument()
    expect(await screen.findByTestId('department-head-insights-divider')).toBeInTheDocument()

    const neutralLegend = screen.getByTestId('department-head-neutral-legend')
    const swatch = neutralLegend.querySelector('[aria-hidden="true"]')

    expect(swatch).toHaveClass('bg-sky-500')
  })
})
