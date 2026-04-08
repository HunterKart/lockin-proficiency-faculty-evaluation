import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import UniversityAdminEvaluationInsightsPage from '@/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage'
import { server } from '@/test/msw/server'

import {
  API_BASE_URL,
  createUniversityOverviewResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from './analysis-pages.helpers'

describe('evaluation results records and overview flow', () => {
  it('keeps screen 1 search state after opening a faculty record and returning from screen 2', async () => {
    const overviewRequests: string[] = []

    installAnalysisResultsHandlers({
      onFacultyOverviewRequest: (request) => {
        overviewRequests.push(new URL(request.url).search)
      },
    })

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    const searchInput = await screen.findByRole('textbox', { name: /Search evaluation results/i })
    await user.type(searchInput, '2025')

    await user.click(screen.getAllByRole('button', { name: /View details for/i })[0])

    await waitFor(() => {
      expect(overviewRequests.at(-1)).toContain('period_id=300')
    })

    await user.click(screen.getByRole('button', { name: 'Back to Evaluation Results' }))

    expect(await screen.findByRole('textbox', { name: /Search evaluation results/i })).toHaveValue(
      '2025',
    )
  })

  it('maps university screen 2 department selections onto the overview contract request', async () => {
    const overviewRequests: string[] = []

    installAnalysisResultsHandlers()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/results/university/overview`, ({ request }) => {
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
      }),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)

    await user.click(await screen.findAllByRole('button', { name: /View details for/i }).then((buttons) => buttons[0]))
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
})
