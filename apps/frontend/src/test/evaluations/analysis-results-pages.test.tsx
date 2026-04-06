import { waitFor, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import DepartmentHeadEvaluationInsightsPage from '@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'
import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import FacultyEvaluationResultsDashboard from '@/features/evaluations/faculty/FacultyEvaluationResultsDashboard'
import UniversityAdminEvaluationInsightsPage from '@/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage'
import UniversityAdminEvaluationResultsDashboard from '@/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard'
import { server } from '@/test/msw/server'

import {
  API_BASE_URL,
  createFacultyDetailResponse,
  createFacultySummaryResponse,
  createUniversityDetailResponse,
  createUniversitySummaryResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from './analysis-pages.helpers'

describe('analysis results and insights pages', () => {
  it('renders faculty summary data and the partial-run warning explicitly', async () => {
    installAnalysisResultsHandlers({
      facultySummary: createFacultySummaryResponse({
        incomplete_result_warning: {
          has_warning: true,
          run_status: 'completed_partial',
        },
      }),
    })

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

    expect(await screen.findByText('These results may be incomplete')).toBeInTheDocument()
    expect(screen.getByText(/finished with partial output/i)).toBeInTheDocument()
    expect(screen.getByText('84.2%')).toBeInTheDocument()
    expect(screen.getByText('Teaching effectiveness')).toBeInTheDocument()
    expect(screen.getByText('clear explanations')).toBeInTheDocument()
  })

  it('maps UI evaluator-source selections to backend query params', async () => {
    const facultySummaryRequests: string[] = []

    installAnalysisResultsHandlers({
      onFacultySummaryRequest: (request) => {
        facultySummaryRequests.push(new URL(request.url).search)
      },
    })

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('84.2%')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Students' }))

    await waitFor(() => {
      expect(facultySummaryRequests.at(-1)).toContain('evaluator_source=student')
    })
    expect(facultySummaryRequests.at(-1)).not.toContain('students')
  })

  it('keeps a valid empty faculty detail distinct from a request failure', async () => {
    installAnalysisResultsHandlers({
      facultySummary: createFacultySummaryResponse({
        empty_state: { is_empty: true, reason: 'no_results_for_filter' },
        summary: {
          overall_score: null,
          quantitative_score_normalized: null,
          qualitative_score: null,
          score_composition: null,
          dominant_sentiment: null,
          low_confidence_response_count: 0,
          partial_fallback: false,
        },
        collections: {
          criterion_scores: [],
          sentiment_distribution: [],
          keyword_summary: [],
        },
      }),
      facultyDetail: createFacultyDetailResponse({
        empty_state: { is_empty: true, reason: 'no_results_for_filter' },
        summary: {
          overall_score: null,
          quantitative_score_normalized: null,
          qualitative_score: null,
          score_composition: null,
          dominant_sentiment: null,
          low_confidence_response_count: 0,
          partial_fallback: false,
        },
        collections: {
          subject_results: [],
          qualitative_responses: [],
        },
      }),
    })

    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    expect(
      await screen.findByText('No faculty analysis detail is available yet'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/No results match the selected evaluator source yet/i),
    ).toBeInTheDocument()
    expect(screen.queryByText(/couldn’t load your evaluation detail/i)).not.toBeInTheDocument()
  })

  it('renders an explicit failure state for request errors', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/summary`, () =>
        HttpResponse.json(
          {
            error: { code: 'ANALYSIS_PIPELINE_DISABLED', message: 'Analysis is disabled.' },
            requestId: 'analysis-disabled',
          },
          { status: 404 },
        ),
      ),
    )

    renderWithQueryClient(<FacultyEvaluationResultsDashboard />)

    expect(await screen.findByText(/couldn’t load your evaluation results/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Analysis is disabled\. Reference ID: analysis-disabled/i),
    ).toBeInTheDocument()
  })

  it('switches department-head insights between department and self contracts', async () => {
    const facultyDetailRequests: string[] = []
    const departmentDetailRequests: string[] = []

    installAnalysisResultsHandlers({
      onFacultyDetailRequest: (request) => {
        facultyDetailRequests.push(new URL(request.url).search)
      },
      onDepartmentDetailRequest: (request) => {
        departmentDetailRequests.push(new URL(request.url).search)
      },
    })

    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)
    const user = userEvent.setup()

    expect(await screen.findByRole('heading', { name: 'Faculty results' })).toBeInTheDocument()
    expect(screen.getByText('Prof. Clara Dizon')).toBeInTheDocument()
    expect(departmentDetailRequests.at(-1) ?? '').toContain('evaluator_source=combined')

    await user.click(screen.getByRole('button', { name: 'Self' }))

    expect(await screen.findByRole('heading', { name: 'Subject results' })).toBeInTheDocument()
    expect(screen.getByText('Distributed Systems')).toBeInTheDocument()
    await waitFor(() => {
      expect(facultyDetailRequests.at(-1)).toContain('evaluator_source=combined')
    })
  })

  it('filters university-admin department snapshots with backend department ids only', async () => {
    installAnalysisResultsHandlers()

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('College of Nursing')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Department' }))
    await user.click(screen.getByRole('option', { name: 'College of Nursing' }))

    expect(await screen.findByText('Selected department')).toBeInTheDocument()
    expect(screen.getByText('Department ID 18')).toBeInTheDocument()
    expect(screen.getAllByText('77.6%')).toHaveLength(2)
    expect(screen.queryByText('College of Computer Studies')).not.toBeInTheDocument()
  })

  it('keeps university-admin insights at the department aggregate boundary', async () => {
    installAnalysisResultsHandlers({
      universityDetail: createUniversityDetailResponse(),
    })

    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)
    const user = userEvent.setup()

    expect(
      await screen.findByRole('heading', { name: 'Department detail rows' }),
    ).toBeInTheDocument()
    expect(screen.getByText('College of Nursing')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Department' }))
    await user.click(screen.getByRole('option', { name: 'College of Nursing' }))

    expect(await screen.findByText('Selected department')).toBeInTheDocument()
    expect(screen.getByText(/materialized department aggregates/i)).toBeInTheDocument()
    expect(screen.queryByText('Prof. Clara Dizon')).not.toBeInTheDocument()
  })

  it('resets the university-admin results department filter when live data invalidates the selection', async () => {
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/summary`,
        ({ request }) => {
          const evaluatorSource = new URL(request.url).searchParams.get('evaluator_source')

          if (evaluatorSource === 'student') {
            return HttpResponse.json(
              createUniversitySummaryResponse({
                summary: {
                  overall_score: 0.764,
                  departments_evaluated_count: 1,
                  departments_total_count: 1,
                  total_faculty_evaluated: 8,
                  dominant_sentiment: 'positive',
                  score_composition: 'single_source_student',
                },
                collections: {
                  criterion_scores: createUniversitySummaryResponse().collections.criterion_scores,
                  department_results_preview: [
                    {
                      department_id: 25,
                      department_name: 'College of Engineering',
                      overall_score: 0.764,
                      faculty_evaluated_count: 8,
                      faculty_total_count: 9,
                      dominant_sentiment: 'positive',
                      score_composition: 'single_source_student',
                    },
                  ],
                },
              }),
            )
          }

          return HttpResponse.json(createUniversitySummaryResponse())
        },
      ),
    )

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('College of Nursing')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Department' }))
    await user.click(screen.getByRole('option', { name: 'College of Nursing' }))

    expect(await screen.findByText('Department ID 18')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Students' }))

    expect(await screen.findByText('College of Engineering')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Department ID 18')).not.toBeInTheDocument()
      expect(
        within(screen.getByRole('combobox', { name: 'Department' })).getByText('All departments'),
      ).toBeInTheDocument()
    })
  })

  it('preserves the university-admin results department filter when the refreshed dataset still contains the selection', async () => {
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/summary`,
        ({ request }) => {
          const evaluatorSource = new URL(request.url).searchParams.get('evaluator_source')

          if (evaluatorSource === 'student') {
            return HttpResponse.json(
              createUniversitySummaryResponse({
                summary: {
                  overall_score: 0.771,
                  departments_evaluated_count: 2,
                  departments_total_count: 2,
                  total_faculty_evaluated: 10,
                  dominant_sentiment: 'positive',
                  score_composition: 'single_source_student',
                },
                collections: {
                  criterion_scores: createUniversitySummaryResponse().collections.criterion_scores,
                  department_results_preview: [
                    {
                      department_id: 12,
                      department_name: 'College of Computer Studies',
                      overall_score: 0.821,
                      faculty_evaluated_count: 4,
                      faculty_total_count: 5,
                      dominant_sentiment: 'positive',
                      score_composition: 'single_source_student',
                    },
                    {
                      department_id: 18,
                      department_name: 'College of Nursing',
                      overall_score: 0.731,
                      faculty_evaluated_count: 6,
                      faculty_total_count: 7,
                      dominant_sentiment: 'neutral',
                      score_composition: 'single_source_student',
                    },
                  ],
                },
              }),
            )
          }

          return HttpResponse.json(createUniversitySummaryResponse())
        },
      ),
    )

    renderWithQueryClient(<UniversityAdminEvaluationResultsDashboard />)
    const user = userEvent.setup()

    expect(await screen.findByText('College of Nursing')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Department' }))
    await user.click(screen.getByRole('option', { name: 'College of Nursing' }))

    expect(await screen.findByText('Department ID 18')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Students' }))

    const resultsDepartmentScoreCard = screen.getByText('Department score').closest('article')
    expect(resultsDepartmentScoreCard).not.toBeNull()

    await waitFor(() => {
      expect(
        within(resultsDepartmentScoreCard as HTMLElement).getByText('73.1%'),
      ).toBeInTheDocument()
      expect(screen.getByText('Department ID 18')).toBeInTheDocument()
      expect(
        within(screen.getByRole('combobox', { name: 'Department' })).getByText(
          'College of Nursing',
        ),
      ).toBeInTheDocument()
    })
  })

  it('resets the university-admin insights department filter when live detail data invalidates the selection', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/results/university/summary`, () =>
        HttpResponse.json(createUniversitySummaryResponse()),
      ),
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/detail`,
        ({ request }) => {
          const evaluatorSource = new URL(request.url).searchParams.get('evaluator_source')

          if (evaluatorSource === 'student') {
            return HttpResponse.json(
              createUniversityDetailResponse({
                collections: {
                  department_results: [
                    {
                      department_id: 25,
                      department_name: 'College of Engineering',
                      overall_score: 0.764,
                      faculty_evaluated_count: 8,
                      faculty_total_count: 9,
                      dominant_sentiment: 'positive',
                      score_composition: 'single_source_student',
                    },
                  ],
                },
              }),
            )
          }

          return HttpResponse.json(createUniversityDetailResponse())
        },
      ),
    )

    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)
    const user = userEvent.setup()

    expect(await screen.findByText('College of Nursing')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Department' }))
    await user.click(screen.getByRole('option', { name: 'College of Nursing' }))

    expect(await screen.findByText('Department ID 18')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Students' }))

    expect(await screen.findByText('College of Engineering')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Department ID 18')).not.toBeInTheDocument()
      expect(
        within(screen.getByRole('combobox', { name: 'Department' })).getByText('All departments'),
      ).toBeInTheDocument()
    })
  })

  it('preserves the university-admin insights department filter when the refreshed detail dataset still contains the selection', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/results/university/summary`, () =>
        HttpResponse.json(createUniversitySummaryResponse()),
      ),
      http.get(
        `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/detail`,
        ({ request }) => {
          const evaluatorSource = new URL(request.url).searchParams.get('evaluator_source')

          if (evaluatorSource === 'student') {
            return HttpResponse.json(
              createUniversityDetailResponse({
                collections: {
                  department_results: [
                    {
                      department_id: 12,
                      department_name: 'College of Computer Studies',
                      overall_score: 0.821,
                      faculty_evaluated_count: 4,
                      faculty_total_count: 5,
                      dominant_sentiment: 'positive',
                      score_composition: 'single_source_student',
                    },
                    {
                      department_id: 18,
                      department_name: 'College of Nursing',
                      overall_score: 0.731,
                      faculty_evaluated_count: 6,
                      faculty_total_count: 7,
                      dominant_sentiment: 'neutral',
                      score_composition: 'single_source_student',
                    },
                  ],
                },
              }),
            )
          }

          return HttpResponse.json(createUniversityDetailResponse())
        },
      ),
    )

    renderWithQueryClient(<UniversityAdminEvaluationInsightsPage />)
    const user = userEvent.setup()

    expect(await screen.findByText('College of Nursing')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Department' }))
    await user.click(screen.getByRole('option', { name: 'College of Nursing' }))

    expect(await screen.findByText('Department ID 18')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Students' }))

    const insightsDepartmentScoreCard = screen.getByText('Department score').closest('article')
    expect(insightsDepartmentScoreCard).not.toBeNull()

    await waitFor(() => {
      expect(
        within(insightsDepartmentScoreCard as HTMLElement).getByText('73.1%'),
      ).toBeInTheDocument()
      expect(screen.getByText('Department ID 18')).toBeInTheDocument()
      expect(
        within(screen.getByRole('combobox', { name: 'Department' })).getByText(
          'College of Nursing',
        ),
      ).toBeInTheDocument()
    })
  })
})
