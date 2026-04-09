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
  createFacultyRecordsResponse,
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

    const pendingScoreCard = screen.getByText('Overall Evaluation Score').closest('article')
    expect(pendingScoreCard).not.toBeNull()
    expect(within(pendingScoreCard as HTMLElement).getByText('84.2')).toBeInTheDocument()
    expect(screen.queryByText('Loading analysis data')).not.toBeInTheDocument()

    releaseSelectedPeriodResponse?.()

    await waitFor(() => {
      const refreshedScoreCard = screen.getByText('Overall Evaluation Score').closest('article')
      expect(refreshedScoreCard).not.toBeNull()
      expect(within(refreshedScoreCard as HTMLElement).getByText('80.1')).toBeInTheDocument()
    })
  })

  it('lets the faculty dashboard broaden back from period to semester and academic-year rollups', async () => {
    const dashboardRequests: string[] = []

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

    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/dashboard`,
        ({ request }) => {
          const search = new URL(request.url).search
          dashboardRequests.push(search)
          const params = new URL(request.url).searchParams
          const scopeId = params.get('scope_id')
          const periodId = params.get('period_id')

          if (scopeId === '700') {
            return HttpResponse.json(
              createFacultyDashboardResponse({
                period: {
                  ...createFacultyDashboardResponse().period,
                  scope_id: 700,
                  scope_level: 'academic_year',
                  scope_label: 'AY 2025-2026',
                  period_id: null,
                  run_id: null,
                  period_label: 'AY 2025-2026',
                  school_year_label: 'AY 2025-2026',
                  semester: null,
                  assessment_period: null,
                },
                summary: {
                  overall_score: 0.788,
                  response_count: 52,
                  previous_term_overall_score: null,
                  has_previous_term: false,
                },
              }),
            )
          }

          if (scopeId === '701') {
            return HttpResponse.json(
              createFacultyDashboardResponse({
                period: {
                  ...createFacultyDashboardResponse().period,
                  scope_id: 701,
                  scope_level: 'semester',
                  scope_label: 'AY 2025-2026 • 1st Semester',
                  period_id: null,
                  run_id: null,
                  period_label: 'AY 2025-2026 • 1st Semester',
                  school_year_label: 'AY 2025-2026',
                  semester: '1st Semester',
                  assessment_period: null,
                },
                summary: {
                  overall_score: 0.809,
                  response_count: 24,
                  previous_term_overall_score: null,
                  has_previous_term: false,
                },
              }),
            )
          }

          if (scopeId === '702' || periodId === '299') {
            return HttpResponse.json(
              createFacultyDashboardResponse({
                period: {
                  ...createFacultyDashboardResponse().period,
                  scope_id: 702,
                  scope_level: 'period',
                  scope_label: 'AY 2025-2026 • 1st Semester • Midterm',
                  period_id: 299,
                  run_id: 900,
                  period_label: 'AY 2025-2026 • 1st Semester • Midterm',
                  school_year_label: 'AY 2025-2026',
                  semester: '1st Semester',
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

    await user.click(screen.getByRole('radio', { name: 'Select Period' }))
    await user.click(screen.getByRole('combobox', { name: 'Academic Year' }))
    await user.click(screen.getByRole('option', { name: 'AY 2025-2026' }))
    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    await user.click(screen.getByRole('option', { name: '1st Semester' }))
    await user.click(screen.getByRole('combobox', { name: 'Period' }))
    await user.click(screen.getByRole('option', { name: 'Midterm' }))

    await waitFor(() => {
      expect(dashboardRequests.at(-1)).toContain('scope_id=702')
    })

    await user.click(screen.getByRole('combobox', { name: 'Period' }))
    await user.click(screen.getByRole('option', { name: 'All periods' }))

    await waitFor(() => {
      expect(dashboardRequests.at(-1)).toContain('scope_id=701')
      expect(dashboardRequests.at(-1)).not.toContain('period_id=')
    })

    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    await user.click(screen.getByRole('option', { name: 'All semesters' }))

    await waitFor(() => {
      expect(dashboardRequests.at(-1)).toContain('scope_id=700')
      expect(dashboardRequests.at(-1)).not.toContain('period_id=')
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
