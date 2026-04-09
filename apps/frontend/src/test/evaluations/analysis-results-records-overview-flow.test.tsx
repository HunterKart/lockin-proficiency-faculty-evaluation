import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import UniversityAdminEvaluationInsightsPage from '@/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage'
import { server } from '@/test/msw/server'

import {
  API_BASE_URL,
  createDepartmentTemplateDetailResponse,
  createFacultyRecordsResponse,
  createFacultyOverviewResponse,
  createUniversityOverviewResponse,
  createUniversityTemplateDetailResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from './analysis-pages.helpers'

describe('evaluation results records and overview flow', () => {
  it('keeps screen 1 filter state after opening a faculty record, then resets all filters from the shared toolbar action on return', async () => {
    const overviewRequests: string[] = []

    installAnalysisResultsHandlers({
      onFacultyOverviewRequest: (request) => {
        overviewRequests.push(new URL(request.url).search)
      },
    })

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    const searchInput = await screen.findByRole('textbox', { name: /Search evaluation results/i })
    const resetButton = screen.getByRole('button', { name: 'Reset filters' })

    expect(resetButton).toBeDisabled()

    await user.type(searchInput, '2025')
    await user.click(screen.getByRole('combobox', { name: 'Academic Year' }))
    await user.click(screen.getByRole('option', { name: 'AY 2025-2026' }))
    expect(resetButton).toBeEnabled()

    await user.click(screen.getAllByRole('button', { name: /View details for/i })[0])

    await waitFor(() => {
      expect(overviewRequests.at(-1)).toContain('period_id=300')
    })

    await user.click(screen.getByRole('button', { name: 'Back to Evaluation Results' }))

    expect(await screen.findByRole('textbox', { name: /Search evaluation results/i })).toHaveValue(
      '2025',
    )
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toHaveTextContent(
      'AY 2025-2026',
    )

    await user.click(screen.getByRole('button', { name: 'Reset filters' }))

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Search evaluation results/i })).toHaveValue('')
    })
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toHaveTextContent(
      'Academic Year',
    )
    expect(screen.getByRole('button', { name: 'Reset filters' })).toBeDisabled()
  })

  it('renders the inline academic term, combined criteria row, and tabbed two-per-page feedback on faculty screen 2', async () => {
    const baseOverview = createFacultyOverviewResponse()

    installAnalysisResultsHandlers({
      facultyOverview: createFacultyOverviewResponse({
        collections: {
          ...baseOverview.collections,
          student_feedback: {
            positive: [
              {
                ...baseOverview.collections.student_feedback.positive[0],
                analysis_response_id: 901,
                text: 'Positive feedback page 1 - item 1',
              },
              {
                ...baseOverview.collections.student_feedback.positive[0],
                analysis_response_id: 902,
                text: 'Positive feedback page 1 - item 2',
              },
              {
                ...baseOverview.collections.student_feedback.positive[0],
                analysis_response_id: 903,
                text: 'Positive feedback page 2 - item 3',
              },
            ],
            neutral: [],
            negative: [],
          },
        },
      }),
    })

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])

    const metricCards = await screen.findByText('Academic Term')
    expect(metricCards.closest('article')).toHaveTextContent('2nd Semester • Finals')
    expect(screen.queryByText('Assessment Period')).not.toBeInTheDocument()

    const criteriaCard = (
      await screen.findByRole('heading', { name: 'Criteria Breakdown', level: 3 })
    ).closest('article')
    expect(criteriaCard).not.toBeNull()
    expect(within(criteriaCard as HTMLElement).queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(within(criteriaCard as HTMLElement).getByText('Student Evaluation')).toBeInTheDocument()
    expect(
      within(criteriaCard as HTMLElement).getByText('Department Head Evaluation'),
    ).toBeInTheDocument()

    const feedbackCard = (
      await screen.findByRole('heading', { name: 'Student Feedback', level: 3 })
    ).closest('article')
    expect(feedbackCard).not.toBeNull()

    await user.click(within(feedbackCard as HTMLElement).getByRole('tab', { name: /Positive/i }))

    expect(
      within(feedbackCard as HTMLElement).getByText('Positive feedback page 1 - item 1'),
    ).toBeInTheDocument()
    expect(
      within(feedbackCard as HTMLElement).getByText('Positive feedback page 1 - item 2'),
    ).toBeInTheDocument()
    expect(
      within(feedbackCard as HTMLElement).queryByText('Positive feedback page 2 - item 3'),
    ).not.toBeInTheDocument()

    await user.click(
      within(feedbackCard as HTMLElement).getByRole('button', {
        name: 'Show next positive feedback page',
      }),
    )

    expect(
      within(feedbackCard as HTMLElement).getByText('Positive feedback page 2 - item 3'),
    ).toBeInTheDocument()
  })

  it('lets the faculty records filters broaden back from period to semester and academic year', async () => {
    installAnalysisResultsHandlers({
      facultyRecords: createFacultyRecordsResponse({
        records: [
          {
            period: {
              scope_id: 700,
              scope_level: 'academic_year',
              scope_label: 'AY 2025-2026',
              period_id: null,
              run_id: null,
              period_label: 'AY 2025-2026',
              school_year_label: 'AY 2025-2026',
              semester: null,
              assessment_period: null,
              assessment_period_label: null,
              run_status: 'completed',
              details_available: false,
              details_unavailable_reason: null,
            },
            student_overall_score: 0.788,
            department_head_overall_score: null,
            overall_score: 0.788,
          },
          {
            period: {
              scope_id: 701,
              scope_level: 'semester',
              scope_label: 'AY 2025-2026 • 1st Semester',
              period_id: null,
              run_id: null,
              period_label: 'AY 2025-2026 • 1st Semester',
              school_year_label: 'AY 2025-2026',
              semester: '1st Semester',
              assessment_period: null,
              assessment_period_label: null,
              run_status: 'completed',
              details_available: false,
              details_unavailable_reason: null,
            },
            student_overall_score: 0.809,
            department_head_overall_score: null,
            overall_score: 0.809,
          },
          {
            period: {
              scope_id: 702,
              scope_level: 'period',
              scope_label: 'AY 2025-2026 • 1st Semester • Midterm',
              period_id: 299,
              run_id: 900,
              period_label: 'AY 2025-2026 • 1st Semester • Midterm',
              school_year_label: 'AY 2025-2026',
              semester: '1st Semester',
              assessment_period: 'midterm',
              assessment_period_label: 'Midterm',
              run_status: 'completed_partial',
              details_available: true,
              details_unavailable_reason: null,
            },
            student_overall_score: 0.801,
            department_head_overall_score: null,
            overall_score: 0.801,
          },
        ],
      }),
    })

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    expect(await screen.findAllByRole('button', { name: /View details for/i })).toHaveLength(3)

    await user.click(screen.getByRole('combobox', { name: 'Academic Year' }))
    await user.click(screen.getByRole('option', { name: 'AY 2025-2026' }))
    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    await user.click(screen.getByRole('option', { name: '1st Semester' }))
    await user.click(screen.getByRole('combobox', { name: 'Assessment Period' }))
    await user.click(screen.getByRole('option', { name: 'Midterm' }))

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /View details for/i })).toHaveLength(1)
    })

    await user.click(screen.getByRole('combobox', { name: 'Assessment Period' }))
    await user.click(screen.getByRole('option', { name: 'All periods' }))

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /View details for/i })).toHaveLength(2)
    })

    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    await user.click(screen.getByRole('option', { name: 'All semesters' }))

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /View details for/i })).toHaveLength(3)
    })
  })

  it('maps university screen 2 department selections onto the overview contract request', async () => {
    const overviewRequests: string[] = []

    installAnalysisResultsHandlers()
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/overview`,
        ({ request }) => {
          const search = new URL(request.url).search
          overviewRequests.push(search)

          if (search.includes('scope=department')) {
            return HttpResponse.json(
              createUniversityOverviewResponse({
                collections: {
                  ...createUniversityOverviewResponse().collections,
                  comparison_chart: {
                    title: 'Department vs University Average',
                    items: [
                      { label: 'Department', overall_score: 0.802, highlighted: true },
                      { label: 'University Average', overall_score: 0.789, highlighted: false },
                    ],
                    is_single_member_scope: false,
                  },
                  student_feedback: {
                    positive: createUniversityOverviewResponse().collections.feedback.positive,
                    neutral: [],
                    negative: [],
                  },
                  department_head_remarks: [
                    createUniversityOverviewResponse().collections.feedback.positive[1],
                  ],
                  feedback: {
                    positive: [],
                    neutral: [],
                    negative: [],
                  },
                },
              }),
            )
          }

          return HttpResponse.json(createUniversityOverviewResponse())
        },
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)

    await user.click(
      await screen
        .findAllByRole('button', { name: /View details for/i })
        .then((buttons) => buttons[0]),
    )
    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await user.click(screen.getByRole('combobox', { name: /Select Department/i }))
    await user.click(screen.getByRole('option', { name: 'College of Computer Studies' }))

    await waitFor(() => {
      const request = overviewRequests.at(-1) ?? ''
      expect(request).toContain('period_id=300')
      expect(request).toContain('scope=department')
      expect(request).toContain('department_id=12')
    })
  })

  it('lets university admins enter screen 3 without a selected department and load the report from the screen 3 filter', async () => {
    const templateDetailRequests: string[] = []

    installAnalysisResultsHandlers({
      onUniversityTemplateDetailRequest: (request) => {
        templateDetailRequests.push(new URL(request.url).search)
      },
    })
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/template-detail`,
        ({ request }) => {
          const searchParams = new URL(request.url).searchParams
          templateDetailRequests.push(new URL(request.url).search)

          if (searchParams.get('scope') === 'department') {
            return HttpResponse.json(
              createUniversityTemplateDetailResponse({
                summary: {
                  ...createDepartmentTemplateDetailResponse().summary,
                },
                collections: {
                  ...createDepartmentTemplateDetailResponse().collections,
                },
                available_departments: createUniversityOverviewResponse().available_departments,
              }),
            )
          }

          return HttpResponse.json(createUniversityTemplateDetailResponse())
        },
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(await screen.findByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(await screen.findByRole('combobox', { name: /Department/i })).toBeInTheDocument()
    expect(
      await screen.findByText(
        'Choose a department in the filters above to render the department-level template-detail report.',
      ),
    ).toBeInTheDocument()
    expect(templateDetailRequests).toHaveLength(0)

    await user.click(screen.getByRole('combobox', { name: /Department/i }))
    await user.click(screen.getByRole('option', { name: 'College of Computer Studies' }))

    await waitFor(() => {
      const request = templateDetailRequests.at(-1) ?? ''
      expect(request).toContain('period_id=300')
      expect(request).toContain('scope=department')
      expect(request).toContain('department_id=12')
    })

    expect(await screen.findByText('Student Evaluation')).toBeInTheDocument()
  })
})
