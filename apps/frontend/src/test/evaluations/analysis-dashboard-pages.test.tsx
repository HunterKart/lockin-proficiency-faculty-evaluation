import { waitFor, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import DepartmentHeadEvaluationResultsDashboard from '@/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard'
import FacultyEvaluationResultsDashboard from '@/features/evaluations/faculty/FacultyEvaluationResultsDashboard'
import UniversityAdminEvaluationResultsDashboard from '@/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard'
import { server } from '@/test/msw/server'

import {
  API_BASE_URL,
  createFacultyDashboardResponse,
  createUniversityDashboardResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from './analysis-pages.helpers'

describe('analysis dashboard pages', () => {
  it('maps faculty select-period filters to the dashboard period id and shows incomplete warnings', async () => {
    const dashboardRequests: string[] = []

    installAnalysisResultsHandlers()
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/dashboard`,
        ({ request }) => {
          dashboardRequests.push(new URL(request.url).search)
          const periodId = new URL(request.url).searchParams.get('period_id')

          if (periodId === '299') {
            return HttpResponse.json(
              createFacultyDashboardResponse({
                period: {
                  ...createFacultyDashboardResponse().period,
                  period_id: 299,
                  assessment_period: 'midterm',
                  run_status: 'completed_partial',
                },
                incomplete_result_warning: {
                  has_warning: true,
                  run_status: 'completed_partial',
                },
                summary: {
                  overall_score: 0.801,
                  response_count: 18,
                  previous_term_overall_score: null,
                  has_previous_term: false,
                },
              }),
            )
          }

          return HttpResponse.json(createFacultyDashboardResponse())
        },
      ),
    )

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('Overall Evaluation Score')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))
    await user.click(screen.getByRole('combobox', { name: 'Academic Year' }))
    await user.click(screen.getByRole('option', { name: 'AY 2025-2026' }))
    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    await user.click(screen.getByRole('option', { name: '1st Semester' }))
    await user.click(screen.getByRole('combobox', { name: 'Period' }))
    await user.click(screen.getByRole('option', { name: 'Midterm' }))

    await waitFor(() => {
      expect(dashboardRequests.at(-1)).toContain('period_id=299')
    })
    expect(await screen.findByText('These results may be incomplete')).toBeInTheDocument()
    expect(screen.getByText(/completed partial/i)).toBeInTheDocument()
    expect(screen.getByText('No prior term')).toBeInTheDocument()
  })

  it('switches the department-head dashboard query between department and self scopes', async () => {
    const dashboardRequests: string[] = []

    installAnalysisResultsHandlers({
      onDepartmentDashboardRequest: (request) => {
        dashboardRequests.push(new URL(request.url).search)
      },
    })

    renderWithQueryClient(<DepartmentHeadEvaluationResultsDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('Overall Department Rating')).toBeInTheDocument()
    expect(dashboardRequests.at(-1) ?? '').toContain('scope=department')

    await user.click(screen.getByRole('radio', { name: 'Self' }))

    expect(await screen.findByText('Overall Evaluation Score')).toBeInTheDocument()
    await waitFor(() => {
      expect(dashboardRequests.at(-1)).toContain('scope=self')
    })
  })

  it('keeps the previous faculty dashboard snapshot visible while a selected-period refetch is in flight', async () => {
    let releaseSelectedPeriodResponse: (() => void) | null = null
    const selectedPeriodResponseReady = new Promise<void>((resolve) => {
      releaseSelectedPeriodResponse = resolve
    })

    installAnalysisResultsHandlers()
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/dashboard`,
        async ({ request }) => {
          const periodId = new URL(request.url).searchParams.get('period_id')

          if (periodId === '299') {
            await selectedPeriodResponseReady
            return HttpResponse.json(
              createFacultyDashboardResponse({
                period: {
                  ...createFacultyDashboardResponse().period,
                  period_id: 299,
                  assessment_period: 'midterm',
                  run_status: 'completed_partial',
                },
                summary: {
                  overall_score: 0.801,
                  response_count: 18,
                  previous_term_overall_score: null,
                  has_previous_term: false,
                },
              }),
            )
          }

          return HttpResponse.json(createFacultyDashboardResponse())
        },
      ),
    )

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('Overall Evaluation Score')).toBeInTheDocument()

    const scoreCard = screen.getByText('Overall Evaluation Score').closest('article')
    expect(scoreCard).not.toBeNull()
    expect(within(scoreCard as HTMLElement).getByText('84.2')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))
    await user.click(screen.getByRole('combobox', { name: 'Academic Year' }))
    await user.click(screen.getByRole('option', { name: 'AY 2025-2026' }))
    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    await user.click(screen.getByRole('option', { name: '1st Semester' }))
    await user.click(screen.getByRole('combobox', { name: 'Period' }))
    await user.click(screen.getByRole('option', { name: 'Midterm' }))

    expect(within(scoreCard as HTMLElement).getByText('84.2')).toBeInTheDocument()
    expect(screen.queryByText('Loading analysis data')).not.toBeInTheDocument()

    releaseSelectedPeriodResponse?.()

    await waitFor(() => {
      expect(within(scoreCard as HTMLElement).getByText('80.1')).toBeInTheDocument()
    })
  })

  it('sends university department scope requests with the selected department id and exposes the admin warning link', async () => {
    const dashboardRequests: string[] = []

    installAnalysisResultsHandlers()
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/dashboard`,
        ({ request }) => {
          dashboardRequests.push(new URL(request.url).search)
          const params = new URL(request.url).searchParams
          const scope = params.get('scope')
          const departmentId = params.get('department_id')

          if (scope === 'department' && departmentId === '18') {
            return HttpResponse.json(
              createUniversityDashboardResponse({
                period: {
                  ...createUniversityDashboardResponse().period,
                  run_status: 'completed_partial',
                },
                incomplete_result_warning: {
                  has_warning: true,
                  run_status: 'completed_partial',
                },
                summary: {
                  overall_score: 0.776,
                  response_count: 88,
                  previous_term_overall_score: 0.741,
                  has_previous_term: true,
                },
              }),
            )
          }

          return HttpResponse.json(createUniversityDashboardResponse())
        },
      ),
    )

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('Overall University Rating')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await user.click(await screen.findByRole('combobox', { name: /Select Department/i }))
    await user.click(screen.getByRole('option', { name: 'College of Nursing' }))

    await waitFor(() => {
      expect(dashboardRequests.at(-1)).toContain('scope=department')
      expect(dashboardRequests.at(-1)).toContain('department_id=18')
    })

    expect(await screen.findByText('These results may be incomplete')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Analysis Runs' })).toHaveAttribute(
      'href',
      '?view=analysis_runs',
    )
    expect(
      within(screen.getByRole('combobox', { name: /Select Department/i })).getByText(
        'College of Nursing',
      ),
    ).toBeInTheDocument()
  })
})
