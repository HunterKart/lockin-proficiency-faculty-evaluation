import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import DepartmentHeadEvaluationInsightsPage from '@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'
import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import UniversityAdminEvaluationInsightsPage from '@/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage'
import { server } from '@/test/msw/server'

import {
  API_BASE_URL,
  createDepartmentOverviewResponse,
  createDepartmentTemplateDetailResponse,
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
      expect(overviewRequests.at(-1)).toContain('timeframe_id=300')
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
      expect(request).toContain('timeframe_id=300')
      expect(request).toContain('scope=department')
      expect(request).toContain('department_id=12')
    })
  })

  it('clears stale department-head summary content while scope changes refetch the overview', async () => {
    let releaseSelfOverview: (() => void) | null = null

    installAnalysisResultsHandlers()
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/department/overview`,
        async ({ request }) => {
          const search = new URL(request.url).searchParams

          if (search.get('scope') === 'self') {
            await new Promise<void>((resolve) => {
              releaseSelfOverview = resolve
            })
            return HttpResponse.json(
              createDepartmentOverviewResponse({
                self_available: true,
                collections: {
                  ...createDepartmentOverviewResponse().collections,
                  comparison_chart: {
                    title: 'Your Score vs Department Average',
                    items: [
                      { label: 'You', overall_score: 0.836, highlighted: true },
                      { label: 'Department Average', overall_score: 0.804, highlighted: false },
                    ],
                    is_single_member_scope: false,
                  },
                },
              }),
            )
          }

          return HttpResponse.json(createDepartmentOverviewResponse())
        },
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])

    expect(
      await screen.findByRole('heading', { name: 'Department vs University Average', level: 3 }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Self' }))

    expect(
      await screen.findByText(
        'Loading the department-head evaluation overview for the selected period.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Department vs University Average', level: 3 }),
    ).not.toBeInTheDocument()

    releaseSelfOverview?.()

    expect(
      await screen.findByRole('heading', { name: 'Your Score vs Department Average', level: 3 }),
    ).toBeInTheDocument()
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
                evaluator_source: createDepartmentTemplateDetailResponse().evaluator_source,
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
      expect(request).toContain('timeframe_id=300')
      expect(request).toContain('scope=department')
      expect(request).toContain('department_id=12')
    })

    expect(await screen.findByText('Student Evaluation')).toBeInTheDocument()
  })
})
