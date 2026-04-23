import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import DepartmentHeadEvaluationInsightsPage from '@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'
import {
  createDepartmentTemplateDetailResponse,
  createDepartmentOverviewResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from '@/test/evaluations/analysis-pages.helpers'
import { resetServerState, server } from '@/test/msw/server'

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})

afterEach(() => {
  server.resetHandlers()
  resetServerState()
})

afterAll(() => {
  server.close()
})

describe('DepartmentHeadEvaluationInsightsPage', () => {
  it('uses the shared pagination footer without a duplicate range summary on the list view', async () => {
    installAnalysisResultsHandlers()

    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    expect(
      await screen.findByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
    expect(await screen.findAllByRole('button', { name: /View details for/i })).not.toHaveLength(0)
    expect(
      await screen.findByText((content) => /^Page \d+ of \d+ \(\d+ total\)$/.test(content)),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Showing .* results/i)).not.toBeInTheDocument()
  })

  it('disables self scope when the backend marks it unavailable', async () => {
    installAnalysisResultsHandlers({
      departmentOverview: createDepartmentOverviewResponse({
        self_available: false,
      }),
    })

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])

    const scopeGroup = await screen.findByRole('radiogroup', { name: 'Evaluation Scope' })
    expect(within(scopeGroup).getByRole('radio', { name: 'Self' })).toBeDisabled()
  })

  it('hides self-authored remarks in self scope and locks detailed self reports to student evaluation only', async () => {
    const baseOverview = createDepartmentOverviewResponse()
    const baseTemplateDetail = createDepartmentTemplateDetailResponse()
    let requestedEvaluatorSource: string | null = null

    installAnalysisResultsHandlers({
      departmentOverview: createDepartmentOverviewResponse({
        collections: {
          ...baseOverview.collections,
          department_head_remarks: [
            {
              ...baseOverview.collections.department_head_remarks[0],
              authored_by_current_user: true,
              text: 'Self-authored remark that should stay hidden in self scope.',
            },
          ],
        },
      }),
      departmentTemplateDetail: createDepartmentTemplateDetailResponse({
        collections: {
          sections: [baseTemplateDetail.collections.sections[0]],
        },
      }),
      onDepartmentTemplateDetailRequest: (request) => {
        requestedEvaluatorSource = new URL(request.url).searchParams.get('evaluator_source')
      },
    })

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('radio', { name: 'Self' }))

    expect(
      await screen.findByRole('heading', { name: 'Student Feedback', level: 3 }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Department Head Remark', level: 3 }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    const evaluationSource = await screen.findByRole('combobox', { name: 'Evaluation Source' })
    expect(evaluationSource).toHaveTextContent('Students')
    expect(evaluationSource).toHaveClass('pointer-events-none')
    expect(await screen.findByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.getByText('Department Head')).toBeInTheDocument()
    expect(screen.getByText('College of Computer Studies')).toBeInTheDocument()
    expect(screen.queryByText('Department Head Evaluation')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Show next template section' }),
    ).not.toBeInTheDocument()
    await waitFor(() => {
      expect(requestedEvaluatorSource).toBe('student')
    })
  })

  it('shows a bottom Generate Report action and forwards the current department report filters to Reports Center', async () => {
    installAnalysisResultsHandlers()

    const user = userEvent.setup()
    window.history.replaceState({}, '', '/department-head/dashboard?view=evaluation_result')

    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))
    await user.click(screen.getByRole('button', { name: 'Generate Report' }))

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('view')).toBe('reports_center')
      expect(params.get('report_scope')).toBe('department')
      expect(params.get('report_academic_year')).toBe('2025-2026')
      expect(params.get('report_semester')).toBe('second-semester')
      expect(params.get('report_period')).toBe('final')
      expect(params.get('report_source')).toBe('combined')
      expect(params.get('report_department_id')).toBe('12')
      expect(params.get('report_department_name')).toBe('College of Computer Studies')
      expect(params.get('report_faculty_name')).toBeNull()
      expect(params.get('report_origin')).toBe('evaluation_result')
    })
  })

  it('disables Generate Report when the selected template-detail report is empty', async () => {
    const emptyTemplateDetail = createDepartmentTemplateDetailResponse()
    emptyTemplateDetail.empty_state = {
      is_empty: true,
      reason: 'no_results_for_filter',
    }
    emptyTemplateDetail.collections.sections = []
    emptyTemplateDetail.summary.respondents_count = 0
    installAnalysisResultsHandlers({
      departmentTemplateDetail: emptyTemplateDetail,
    })

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(
      await screen.findByText('No template-based evaluation report is available yet'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Report' })).toBeDisabled()
  })
})
