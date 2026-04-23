import { renderWithQueryClient } from '@/test/utils'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import UniversityAdminEvaluationResultsDashboard from '@/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard'
import {
  createUniversityDashboardResponse,
  createUniversityRecordsResponse,
} from '@/test/evaluations/analysis-pages.helpers'

const mockUseQuery = vi.fn()
const mockUseUniversityAnalysisRecords = vi.fn()

vi.mock('@tanstack/react-query', async () => {
  const actual =
    await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')

  return {
    ...actual,
    useQuery: (options: unknown) => mockUseQuery(options),
  }
})

vi.mock('@/hooks/useEvaluationAnalysis', () => ({
  universityAnalysisDashboardQueryOptions: (params?: {
    periodId?: number
    scope?: 'university' | 'department'
    departmentId?: number
  }) => ({
    queryKey: [
      'university-dashboard',
      params?.scope ?? 'university',
      params?.periodId ?? null,
      params?.departmentId ?? null,
    ],
  }),
  useUniversityAnalysisRecords: () => mockUseUniversityAnalysisRecords(),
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

async function chooseDepartmentOption(
  user: ReturnType<typeof userEvent.setup>,
  option: string,
): Promise<void> {
  if (!screen.queryByPlaceholderText('Search department...')) {
    await user.click(screen.getByRole('combobox', { name: /Select Department/i }))
  }

  const searchInput = await screen.findByPlaceholderText('Search department...')
  await user.clear(searchInput)
  await user.type(searchInput, option)

  const listbox = await screen.findByRole('listbox')
  await user.click(within(listbox).getByRole('option', { name: option }))
}

describe('UniversityAdminEvaluationResultsDashboard', () => {
  beforeEach(() => {
    mockUseUniversityAnalysisRecords.mockReturnValue(
      createQueryResult(createUniversityRecordsResponse()),
    )
    mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      const scope = queryKey[1] === 'department' ? 'department' : 'university'
      const departmentId = typeof queryKey[3] === 'number' ? queryKey[3] : 12

      return createQueryResult(
        createUniversityDashboardResponse({
          summary:
            scope === 'department'
              ? {
                  overall_score: 0.776,
                  response_count: 88,
                  previous_term_overall_score: 0.741,
                  has_previous_term: true,
                }
              : createUniversityDashboardResponse().summary,
          collections:
            scope === 'department'
              ? {
                  ...createUniversityDashboardResponse().collections,
                  comparison_chart: {
                    title: 'Department Scores',
                    items: [
                      {
                        label:
                          departmentId === 18
                            ? 'College of Nursing'
                            : 'College of Computer Studies',
                        overall_score: 0.776,
                        highlighted: true,
                      },
                    ],
                    is_single_member_scope: false,
                  },
                }
              : createUniversityDashboardResponse().collections,
        }),
      )
    })
  })

  it('defaults to university scope with the time filters visible but locked', () => {
    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)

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

  it('shows the department filter and department KPI title when department scope is chosen', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)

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
  })

  it('uses canonical records filters for current labels and select-period options', async () => {
    const user = userEvent.setup()

    mockUseUniversityAnalysisRecords.mockReturnValue(
      createQueryResult(
        createUniversityRecordsResponse({
          records: [createUniversityRecordsResponse().records[0]],
          filters: {
            school_year_labels: ['AY 2025-2026', 'AY 2024-2025'],
            semesters: ['2nd Semester', '1st Semester'],
            assessment_periods: ['final', 'midterm'],
          },
        }),
      ),
    )

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)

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

  it('uses the shared searchable department picker backed by live department names', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await user.click(screen.getByRole('combobox', { name: /Select Department/i }))

    const listbox = await screen.findByRole('listbox')
    expect(
      within(listbox).getByRole('option', {
        name: 'College of Computer Studies',
      }),
    ).toBeInTheDocument()

    await chooseDepartmentOption(user, 'College of Nursing')

    expect(
      within(screen.getByRole('combobox', { name: /Select Department/i })).getByText(
        'College of Nursing',
      ),
    ).toBeInTheDocument()
  })

  it('keeps the shared department picker disabled with explicit empty copy when no live departments exist', async () => {
    const user = userEvent.setup()

    mockUseQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      const scope = queryKey[1] === 'department' ? 'department' : 'university'

      return createQueryResult(
        createUniversityDashboardResponse({
          empty_state:
            scope === 'department'
              ? {
                  is_empty: true,
                  reason: 'no_scope_results',
                }
              : createUniversityDashboardResponse().empty_state,
          available_departments: [],
        }),
      )
    })

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)

    await user.click(screen.getByRole('radio', { name: 'Department' }))

    expect(screen.getByRole('combobox', { name: /Select Department/i })).toBeDisabled()
    expect(screen.getByText('No Departments Available')).toBeInTheDocument()
    expect(
      screen.getByText('No department dashboard results are available yet'),
    ).toBeInTheDocument()
  })

  it('switches the analytics heading for university sentiment and keeps neutral blue', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)

    await user.click(screen.getByRole('tab', { name: /Sentiment Breakdown/i }))

    expect(
      screen.getByRole('heading', { name: 'University Sentiment Distribution', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/sentiment breakdown fallback/i)).toBeInTheDocument()
    expect(screen.getByTestId('university-admin-insights-divider')).toBeInTheDocument()

    const neutralLegend = screen.getByTestId('university-admin-neutral-legend')
    const swatch = neutralLegend.querySelector('[aria-hidden="true"]')

    expect(swatch).toHaveClass('bg-sky-500')
  })
})
