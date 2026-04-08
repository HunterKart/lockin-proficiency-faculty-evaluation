import { screen, within } from '@testing-library/react'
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
  it('switches from university to department scope and locks university reports to the combined source', async () => {
    installAnalysisResultsHandlers()
    mswServer.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/results/university/overview`, ({ request }) => {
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
      }),
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/template-detail`,
        ({ request }) => {
          const searchParams = new URL(request.url).searchParams
          if (searchParams.get('scope') === 'department') {
            return HttpResponse.json(
              createUniversityTemplateDetailResponse({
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
    await user.click(screen.getByRole('combobox', { name: /Select Department/i }))
    await user.click(screen.getByRole('option', { name: 'College of Computer Studies' }))

    expect(
      await screen.findByRole('heading', { name: 'Department Head Remark', level: 3 }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    const reportScopeGroup = await screen.findByRole('radiogroup', { name: 'Evaluation Scope' })
    await user.click(within(reportScopeGroup).getByRole('radio', { name: 'University' }))

    const sourceGroup = screen.getByRole('radiogroup', { name: 'Evaluation Source' })
    expect(within(sourceGroup).getByRole('radio', { name: 'Combined' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(within(sourceGroup).getByRole('radio', { name: 'Students' })).toBeDisabled()
    expect(within(sourceGroup).getByRole('radio', { name: 'Dept. Head' })).toBeDisabled()
  })
})
