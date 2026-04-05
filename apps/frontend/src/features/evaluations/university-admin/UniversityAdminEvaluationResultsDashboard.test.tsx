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

import UniversityAdminEvaluationResultsDashboard from '@/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard'

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function chooseDepartmentOption(
  user: ReturnType<typeof userEvent.setup>,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: /Select Department/i }))
  const searchInput = screen.getByPlaceholderText('Search department or head...')
  await user.clear(searchInput)
  await user.type(searchInput, option)
  await user.click(screen.getByRole('option', { name: new RegExp(escapeForRegExp(option), 'i') }))
}

describe('UniversityAdminEvaluationResultsDashboard', { timeout: 20000 }, () => {
  it('defaults to university scope with the time filters visible but locked', () => {
    render(<UniversityAdminEvaluationResultsDashboard />)

    expect(
      screen.getByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'University' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('radio', { name: 'Current Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByText('Overall University Rating')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'University Performance Trends', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Select Department' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Semester' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeDisabled()
  })

  it(
    'shows the department filter and department KPI title when department scope is chosen',
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup()

      render(<UniversityAdminEvaluationResultsDashboard />)

      await user.click(screen.getByRole('radio', { name: 'Department' }))

      expect(screen.getByRole('radio', { name: 'Department' })).toHaveAttribute(
        'aria-checked',
        'true',
      )
      expect(screen.getByRole('combobox', { name: /Select Department/i })).not.toBeDisabled()
      expect(screen.getByText('Overall Department Rating')).toBeInTheDocument()
      expect(
        screen.getByRole('heading', { name: 'Department Performance Trends', level: 3 }),
      ).toBeInTheDocument()
      expect(screen.getByRole('combobox', { name: 'Academic Year' })).toBeDisabled()
      expect(screen.getByRole('combobox', { name: 'Semester' })).toBeDisabled()
      expect(screen.getByRole('combobox', { name: 'Period' })).toBeDisabled()
    },
  )

  it('uses the shared searchable department picker with full department and head names', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await user.click(screen.getByRole('combobox', { name: /Select Department/i }))

    expect(
      screen.getByRole('option', {
        name: /College of Computer Studies — Dr\. Janette Tanquis/i,
      }),
    ).toBeInTheDocument()

    await user.clear(screen.getByPlaceholderText('Search department or head...'))
    await user.type(screen.getByPlaceholderText('Search department or head...'), 'Tanquis')
    await user.click(
      screen.getByRole('option', {
        name: /College of Computer Studies — Dr\. Janette Tanquis/i,
      }),
    )

    expect(screen.getByRole('combobox', { name: /Select Department/i })).toHaveTextContent(
      'College of Computer Studies',
    )
  })

  it(
    'expands the department filter set when Select Period is chosen',
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup()

      render(<UniversityAdminEvaluationResultsDashboard />)

      await user.click(screen.getByRole('radio', { name: 'Department' }))
      await chooseDepartmentOption(user, 'College of Nursing')
      await user.click(screen.getByRole('radio', { name: 'Select Period' }))

      expect(screen.getByRole('radio', { name: 'Select Period' })).toHaveAttribute(
        'aria-checked',
        'true',
      )
      expect(screen.getByRole('combobox', { name: /Select Department/i })).not.toBeDisabled()
      expect(screen.getByRole('combobox', { name: 'Semester' })).not.toBeDisabled()
      expect(screen.getByRole('combobox', { name: 'Period' })).not.toBeDisabled()
      expect(screen.getByRole('combobox', { name: 'Academic Year' })).not.toBeDisabled()
    },
  )

  it('switches the analytics heading for university sentiment and keeps neutral blue', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminEvaluationResultsDashboard />)

    await user.click(screen.getByRole('tab', { name: /Sentiment Breakdown/i }))

    expect(
      screen.getByRole('heading', { name: 'University Sentiment Distribution', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.queryAllByTestId('echarts-surface')).toHaveLength(0)
    expect(screen.getByLabelText(/sentiment breakdown fallback/i)).toBeInTheDocument()
    expect(screen.getByTestId('university-admin-insights-divider')).toBeInTheDocument()

    const neutralLegend = screen.getByTestId('university-admin-neutral-legend')
    const swatch = neutralLegend.querySelector('[aria-hidden="true"]')

    expect(swatch).toHaveClass('bg-sky-500')
  })
})
