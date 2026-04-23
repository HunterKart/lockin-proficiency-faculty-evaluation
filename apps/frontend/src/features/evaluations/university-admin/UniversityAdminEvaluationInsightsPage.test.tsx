import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import UniversityAdminEvaluationInsightsPage from '@/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage'

import {
  API_BASE_URL,
  createDepartmentTemplateDetailResponse,
  createUniversityOverviewResponse,
  createUniversityTemplateDetailResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from '@/test/evaluations/analysis-pages.helpers'
import { resetServerState, server as mswServer } from '@/test/msw/server'

beforeAll(() => {
  mswServer.listen({ onUnhandledRequest: 'error' })
})

afterEach(() => {
  mswServer.resetHandlers()
  resetServerState()
})

afterAll(() => {
  mswServer.close()
})

describe('UniversityAdminEvaluationInsightsPage', () => {
  it('uses the shared pagination footer without a duplicate range summary on the list view', async () => {
    installAnalysisResultsHandlers()

    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)

    expect(
      await screen.findByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
    expect(await screen.findAllByRole('button', { name: /View details for/i })).not.toHaveLength(0)
    expect(
      await screen.findByText((content) => /^Page \d+ of \d+ \(\d+ total\)$/.test(content)),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Showing .* results/i)).not.toBeInTheDocument()
  })

  it('allows report entry without a preselected department and keeps university report sources locked to combined', async () => {
    installAnalysisResultsHandlers()
    mswServer.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/overview`,
        ({ request }) => {
          const searchParams = new URL(request.url).searchParams
          if (searchParams.get('scope') === 'department') {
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
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/template-detail`,
        ({ request }) => {
          const searchParams = new URL(request.url).searchParams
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

    const summaryScopeGroup = await screen.findByRole('radiogroup', { name: 'Evaluation Scope' })
    expect(within(summaryScopeGroup).getByRole('radio', { name: 'University' })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    await user.click(within(summaryScopeGroup).getByRole('radio', { name: 'Department' }))
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(
      await screen.findByText('Select a department to load detailed results'),
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Department/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rating Scale Legend' })).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: /Department/i }))
    await user.click(screen.getByRole('option', { name: 'College of Computer Studies' }))

    expect(await screen.findByText('Overall Quantitative Score (60%)')).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Overall Feedback', level: 3 }),
    ).not.toBeInTheDocument()

    const reportScopeGroup = await screen.findByRole('radiogroup', { name: 'Evaluation Scope' })
    await user.click(within(reportScopeGroup).getByRole('radio', { name: 'University' }))

    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toHaveTextContent(
      'Combined',
    )
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeDisabled()
  })

  it('shows a bottom Generate Report action and forwards the current university report filters to Reports Center', async () => {
    installAnalysisResultsHandlers()

    const user = userEvent.setup()
    window.history.replaceState({}, '', '/university-admin/dashboard?view=evaluation_result')

    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))
    await user.click(screen.getByRole('button', { name: 'Generate Report' }))

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('view')).toBe('reports_center')
      expect(params.get('report_scope')).toBe('university')
      expect(params.get('report_academic_year')).toBe('2025-2026')
      expect(params.get('report_semester')).toBe('second-semester')
      expect(params.get('report_period')).toBe('final')
      expect(params.get('report_source')).toBe('combined')
      expect(params.get('report_department_id')).toBeNull()
      expect(params.get('report_department_name')).toBeNull()
      expect(params.get('report_origin')).toBe('evaluation_result')
    })
  })

  it('disables Generate Report when the selected template-detail report is empty', async () => {
    const emptyTemplateDetail = createUniversityTemplateDetailResponse()
    emptyTemplateDetail.empty_state = {
      is_empty: true,
      reason: 'no_results_for_filter',
    }
    emptyTemplateDetail.collections.sections = []
    emptyTemplateDetail.summary.respondents_count = 0
    installAnalysisResultsHandlers({
      universityTemplateDetail: emptyTemplateDetail,
    })

    const user = userEvent.setup()
    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(
      await screen.findByText('No template-based university report is available yet'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Report' })).toBeDisabled()
  })
})
