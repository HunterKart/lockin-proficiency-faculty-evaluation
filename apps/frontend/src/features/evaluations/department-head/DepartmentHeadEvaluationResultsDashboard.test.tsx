import { renderWithQueryClient } from '@/test/utils'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import DepartmentHeadEvaluationResultsDashboard from '@/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard'
import {
  createDepartmentDashboardResponse,
  createDepartmentRecordsResponse,
} from '@/test/evaluations/analysis-pages.helpers'

const mockUseQuery = vi.fn()
const mockUseDepartmentAnalysisRecords = vi.fn()

vi.mock('@tanstack/react-query', async () => {
  const actual =
    await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')

  return {
    ...actual,
    useQuery: (options: unknown) => mockUseQuery(options),
  }
})

vi.mock('@/hooks/useEvaluationAnalysis', () => ({
  departmentAnalysisDashboardQueryOptions: (params?: {
    periodId?: number
    scope?: 'department' | 'self'
  }) => ({
    queryKey: ['department-dashboard', params?.scope ?? 'department', params?.periodId ?? null],
  }),
  useDepartmentAnalysisRecords: () => mockUseDepartmentAnalysisRecords(),
}))

function createQueryResult<T>(data: T) {
  return {
    data,
    isPending: false,
    isFetching: false,
    isError: false,
    error: null,
  }
}

describe('DepartmentHeadEvaluationResultsDashboard', () => {
  beforeEach(() => {
    mockUseDepartmentAnalysisRecords.mockReturnValue(
      createQueryResult(createDepartmentRecordsResponse()),
    )
    mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      const scope = queryKey[1] === 'self' ? 'self' : 'department'

      return createQueryResult(
        createDepartmentDashboardResponse({
          scope:
            scope === 'self'
              ? {
                  scope: 'department',
                  department_id: 12,
                  department_name: 'College of Computer Studies',
                }
              : createDepartmentDashboardResponse().scope,
        }),
      )
    })
  })

  it('defaults to the department scope with current-period filters locked', () => {
    renderWithQueryClient(<DepartmentHeadEvaluationResultsDashboard />)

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

  it('switches to self scope and updates the dashboard copy accordingly', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<DepartmentHeadEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Self' }))

    expect(screen.getByRole('radio', { name: 'Self' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Overall Evaluation Score')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Performance Trends', level: 3 }),
    ).toBeInTheDocument()
  })

  it('enables the filters when Select Period is chosen', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<DepartmentHeadEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))

    expect(screen.getByRole('radio', { name: 'Select Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Semester' })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Period' })).not.toBeDisabled()
  })

  it('uses canonical records filters for disabled current labels and select-period options', async () => {
    const user = userEvent.setup()

    mockUseDepartmentAnalysisRecords.mockReturnValue(
      createQueryResult(
        createDepartmentRecordsResponse({
          records: [createDepartmentRecordsResponse().records[0]],
          filters: {
            school_year_labels: ['AY 2025-2026', 'AY 2024-2025'],
            semesters: ['2nd Semester', '1st Semester'],
            assessment_periods: ['final', 'midterm'],
          },
        }),
      ),
    )

    renderWithQueryClient(<DepartmentHeadEvaluationResultsDashboard />)

    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toHaveTextContent(
      'AY 2025-2026',
    )
    expect(screen.getByRole('combobox', { name: 'Semester' })).toHaveTextContent('2nd Semester')
    expect(screen.getByRole('combobox', { name: 'Period' })).not.toHaveTextContent(
      'No Periods Available',
    )

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))
    await user.click(screen.getByRole('combobox', { name: 'Academic Year' }))
    expect(screen.getByRole('option', { name: 'AY 2024-2025' })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    expect(screen.getByRole('option', { name: '1st Semester' })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('combobox', { name: 'Period' }))
    expect(screen.getByRole('option', { name: 'Midterm' })).toBeInTheDocument()
  })

  it('switches the analytics title for the department sentiment view and keeps neutral blue', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<DepartmentHeadEvaluationResultsDashboard />)

    await user.click(screen.getByRole('tab', { name: /Sentiment Breakdown/i }))

    expect(
      screen.getByRole('heading', { name: 'Department Sentiment Distribution', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/sentiment breakdown fallback/i)).toBeInTheDocument()
    expect(screen.getByTestId('department-head-insights-divider')).toBeInTheDocument()

    const neutralLegend = screen.getByTestId('department-head-neutral-legend')
    const swatch = neutralLegend.querySelector('[aria-hidden="true"]')

    expect(swatch).toHaveClass('bg-sky-500')
  })
})
