import { renderWithQueryClient } from '@/test/utils'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import FacultyEvaluationResultsDashboard from '@/features/evaluations/faculty/FacultyEvaluationResultsDashboard'
import {
  createFacultyDashboardResponse,
  createFacultyRecordsResponse,
} from '@/test/evaluations/analysis-pages.helpers'

const mockUseQuery = vi.fn()
const mockUseFacultyAnalysisRecords = vi.fn()

vi.mock('@tanstack/react-query', async () => {
  const actual =
    await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')

  return {
    ...actual,
    useQuery: (options: unknown) => mockUseQuery(options),
  }
})

vi.mock('@/hooks/useEvaluationAnalysis', () => ({
  facultyAnalysisDashboardQueryOptions: (params?: { periodId?: number }) => ({
    queryKey: ['faculty-dashboard', params?.periodId ?? null],
  }),
  useFacultyAnalysisRecords: () => mockUseFacultyAnalysisRecords(),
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

describe('FacultyEvaluationResultsDashboard', () => {
  beforeEach(() => {
    mockUseFacultyAnalysisRecords.mockReturnValue(createQueryResult(createFacultyRecordsResponse()))
    mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) =>
      createQueryResult(
        createFacultyDashboardResponse({
          period:
            typeof queryKey[1] === 'number'
              ? {
                  ...createFacultyDashboardResponse().period,
                  period_id: queryKey[1],
                }
              : createFacultyDashboardResponse().period,
        }),
      ),
    )
  })

  it('renders the restored dashboard structure with current-period filters locked', () => {
    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

    expect(
      screen.getByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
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
    const overallScoreCard = screen.getByText('Overall Evaluation Score').closest('article')
    expect(overallScoreCard).not.toBeNull()
    expect(within(overallScoreCard as HTMLElement).getByText('84.2')).toBeInTheDocument()
    expect(screen.getByText('+4.8')).toBeInTheDocument()
    expect(
      screen.queryByText(/Improved from the previous evaluation cycle/i),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/student submissions included/i)).not.toBeInTheDocument()
  })

  it('enables the restored filters when Select Period is chosen', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))

    expect(screen.getByRole('radio', { name: 'Select Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Semester' })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Period' })).not.toBeDisabled()
  })

  it('uses canonical records filters for current labels and select-period options', async () => {
    const user = userEvent.setup()

    mockUseFacultyAnalysisRecords.mockReturnValue(
      createQueryResult(
        createFacultyRecordsResponse({
          records: [createFacultyRecordsResponse().records[0]],
          filters: {
            school_year_labels: ['AY 2025-2026', 'AY 2024-2025'],
            semesters: ['2nd Semester', '1st Semester'],
            assessment_periods: ['final', 'midterm'],
          },
        }),
      ),
    )

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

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

  it('keeps strengths and feedback cloud inside one divided panel and uses blue for neutral feedback', () => {
    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

    expect(
      screen.getByRole('heading', { name: 'Strength & Concerns', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Feedback Cloud', level: 3 })).toBeInTheDocument()
    expect(screen.getByTestId('insights-divider')).toBeInTheDocument()

    const neutralLegend = screen.getByTestId('feedback-neutral-legend')
    const swatch = neutralLegend.querySelector('[aria-hidden="true"]')

    expect(swatch).toHaveClass('bg-sky-500')
  })

  it('shows the insufficient-history note when only one trend point is available', () => {
    mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) =>
      createQueryResult(
        createFacultyDashboardResponse({
          period:
            typeof queryKey[1] === 'number'
              ? {
                  ...createFacultyDashboardResponse().period,
                  period_id: queryKey[1],
                }
              : createFacultyDashboardResponse().period,
          collections: {
            ...createFacultyDashboardResponse().collections,
            trend_points: [createFacultyDashboardResponse().collections.trend_points[0]],
          },
        }),
      ),
    )

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

    expect(screen.getByText('Not enough history to show a reliable trend yet.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide notice' })).toBeInTheDocument()
  })

  it('keeps canonical filter controls available when backend filters exist without current records', async () => {
    const user = userEvent.setup()

    mockUseFacultyAnalysisRecords.mockReturnValue(
      createQueryResult({
        ...createFacultyRecordsResponse(),
        empty_state: {
          is_empty: true,
          reason: 'no_completed_run',
        },
        records: [],
      }),
    )
    mockUseQuery.mockReturnValue(
      createQueryResult(
        createFacultyDashboardResponse({
          empty_state: {
            is_empty: true,
            reason: 'no_completed_run',
          },
          summary: {
            overall_score: null,
            response_count: 0,
            previous_term_overall_score: null,
            has_previous_term: false,
          },
          collections: {
            ...createFacultyDashboardResponse().collections,
            trend_points: [],
            keyword_summary: [],
          },
        }),
      ),
    )

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))

    expect(screen.getByRole('combobox', { name: 'Academic Year' })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Semester' })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Period' })).not.toBeDisabled()
  })

  it('switches the analytics heading when the chart tab changes', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

    expect(
      screen.getByRole('heading', { name: 'Performance Trends', level: 3 }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: /Sentiment Breakdown/i }))

    expect(
      screen.getByRole('heading', { name: 'Sentiment Distribution', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/sentiment breakdown fallback/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/word cloud showing overall feedback themes/i)).toBeInTheDocument()
  })
})
