import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AnalysisResultEvaluatorSource } from '@/api/evaluations/analysis'
import FacultyDirectoryPage from '@/features/evaluations/shared/FacultyDirectoryPage'
import { createDefaultFacultyAnalysisTemplateDetail } from '@/test/api/evaluations'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const {
  mockUseFacultyDirectoryList,
  mockUseFacultyDirectoryDetail,
  mockUseGenerateFacultyDirectoryReportContext,
} = vi.hoisted(() => ({
  mockUseFacultyDirectoryList: vi.fn(),
  mockUseFacultyDirectoryDetail: vi.fn(),
  mockUseGenerateFacultyDirectoryReportContext: vi.fn(),
}))

vi.mock('@/hooks/useFacultyDirectory', () => ({
  useFacultyDirectoryList: mockUseFacultyDirectoryList,
  useFacultyDirectoryDetail: mockUseFacultyDirectoryDetail,
  useGenerateFacultyDirectoryReportContext: mockUseGenerateFacultyDirectoryReportContext,
}))

const FACULTY_ROWS = [
  {
    faculty_user_id: 11,
    faculty_id: 'UCLM-FAC-001',
    full_name: 'Dr. Alexander Y. Bucol',
    department: 'College of Computer Studies',
    latest_evaluation_score: 0.842,
  },
  {
    faculty_user_id: 14,
    faculty_id: 'UCLM-FAC-004',
    full_name: 'Engr. Virginia Verdun',
    department: 'College of Computer Studies',
    latest_evaluation_score: 0.817,
  },
  {
    faculty_user_id: 21,
    faculty_id: 'UCLM-FAC-0302',
    full_name: 'Ariana Morales',
    department: 'Education and Communication',
    latest_evaluation_score: 0.714,
  },
] as const

function buildListResult(search?: string, departmentId?: number) {
  const available_departments = [
    { department_id: 1, department_name: 'College of Computer Studies' },
    { department_id: 2, department_name: 'Education and Communication' },
  ]
  const selectedDepartmentName =
    available_departments.find((item) => item.department_id === departmentId)?.department_name ??
    null
  const tokens = (search ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  const items = FACULTY_ROWS.filter((item) => {
    if (selectedDepartmentName && item.department !== selectedDepartmentName) {
      return false
    }
    if (tokens.length === 0) {
      return true
    }
    const haystack = `${item.faculty_id} ${item.full_name} ${item.department}`.toLowerCase()
    return tokens.every((token) => haystack.includes(token))
  }).map((item) => ({
    ...item,
    latest_evaluation_period: {
      period_id: 301,
      academic_year_id: 2,
      semester_id: 5,
      academic_year_label: '2025 - 2026',
      semester_label: '2nd Semester',
      assessment_period: 'final',
      assessment_period_label: 'Final',
    },
  }))

  return {
    data: {
      items,
      available_departments,
      pagination: {
        page: 1,
        page_size: 5,
        total_items: items.length,
        total_pages: items.length === 0 ? 0 : 1,
      },
    },
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
  }
}

function buildDetailResult(
  facultyUserId: number,
  evaluationSource: AnalysisResultEvaluatorSource = 'combined',
) {
  const faculty = FACULTY_ROWS.find((item) => item.faculty_user_id === facultyUserId)
  const report = createDefaultFacultyAnalysisTemplateDetail()
  report.evaluator_source.selected = evaluationSource

  if (evaluationSource === 'student') {
    report.collections.sections = report.collections.sections.filter(
      (section) => section.evaluator_source === 'student',
    )
    report.summary.respondents_count = 27
    report.selected_subject_id = 77
  } else if (evaluationSource === 'department_head') {
    report.collections.sections = report.collections.sections.filter(
      (section) => section.evaluator_source === 'department_head',
    )
    report.summary.respondents_count = 1
    report.selected_subject_id = null
  } else {
    report.summary.respondents_count = 28
    report.selected_subject_id = null
  }

  return {
    data: faculty
      ? {
          faculty_info: {
            faculty_user_id: faculty.faculty_user_id,
            faculty_id: faculty.faculty_id,
            full_name: faculty.full_name,
            department_name: faculty.department,
            university_name: 'University of Cebu Lapu-Lapu and Mandaue',
          },
          filter_options: {
            academic_years: [{ id: 2, label: '2025 - 2026' }],
            semesters: [{ id: 5, academic_year_id: 2, label: '2nd Semester' }],
            periods: [
              {
                period_id: 301,
                academic_year_id: 2,
                semester_id: 5,
                academic_year_label: '2025 - 2026',
                semester_label: '2nd Semester',
                assessment_period: 'final',
                assessment_period_label: 'Final',
              },
            ],
            evaluation_sources: ['combined', 'student', 'department_head'],
            subjects: [
              { subject_id: 77, subject_code: 'CS-401', subject_name: 'Distributed Systems' },
            ],
          },
          default_values: {
            academic_year_id: 2,
            semester_id: 5,
            period_id: 301,
            evaluation_source: evaluationSource,
            subject_id: report.selected_subject_id,
          },
          respondent_count: report.summary.respondents_count,
          rating_legend: [{ label: 'Excellent', range: '4.20 - 5.00' }],
          report,
        }
      : undefined,
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
  }
}

describe('FacultyDirectoryPage', { timeout: 30_000 }, () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/?view=faculty_directory')

    mockUseFacultyDirectoryList.mockImplementation(
      (params?: { search?: string; department_id?: number }) =>
        buildListResult(params?.search, params?.department_id),
    )
    mockUseFacultyDirectoryDetail.mockImplementation(
      (
        facultyUserId: number | null,
        params?: { evaluation_source?: AnalysisResultEvaluatorSource },
      ) =>
        facultyUserId == null
          ? { data: undefined, isPending: false, isError: false, isFetching: false, error: null }
          : buildDetailResult(facultyUserId, params?.evaluation_source),
    )
    mockUseGenerateFacultyDirectoryReportContext.mockImplementation(
      (facultyUserId: number | null) => ({
        mutate: (
          _payload: unknown,
          options?: {
            onSuccess?: (response: {
              report_context_token: string
              redirect_url_to_reports_center_step_3: string
            }) => void
          },
        ) => {
          if (facultyUserId == null) {
            return
          }
          options?.onSuccess?.({
            report_context_token: `faculty-directory-${facultyUserId}-report`,
            redirect_url_to_reports_center_step_3: `?view=reports_center&report_context_token=faculty-directory-${facultyUserId}-report`,
          })
        },
        isPending: false,
        isError: false,
        error: null,
      }),
    )
  })

  it('renders the live university-admin directory with department context', async () => {
    renderWithQueryClient(<FacultyDirectoryPage />)

    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Faculty Directory', level: 2 })).toBeInTheDocument()
    expect(screen.getByPlaceholderText("Search teacher's name...")).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Department' })).toBeInTheDocument()

    expect(await screen.findByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Department' })).toBeInTheDocument()
    expect(screen.getAllByText('College of Computer Studies').length).toBeGreaterThan(0)
    expect(screen.getByText(/Page 1 of/i)).toBeInTheDocument()
  })

  it('filters the live list using the search query', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<FacultyDirectoryPage />)
    await screen.findByText('Dr. Alexander Y. Bucol')

    await user.type(screen.getByPlaceholderText("Search teacher's name..."), 'Virginia')

    expect(await screen.findByText('Engr. Virginia Verdun')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Dr. Alexander Y. Bucol')).not.toBeInTheDocument()
    })
  })

  it('filters the live list by department for university admins', async () => {
    const user = userEvent.setup()

    renderWithQueryClient(<FacultyDirectoryPage />)
    await screen.findByText('Dr. Alexander Y. Bucol')

    await selectOptionByLabel(user, 'Department', 'Education and Communication')

    expect(await screen.findByText('Ariana Morales')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Dr. Alexander Y. Bucol')).not.toBeInTheDocument()
    })
    expect(screen.queryByText('Engr. Virginia Verdun')).not.toBeInTheDocument()
  })

  it('opens the shared evaluation report layout and hides subject for dept-head source', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<FacultyDirectoryPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )

    expect(await screen.findByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(screen.getByText('Open-Ended Questions')).toBeInTheDocument()
    expect(screen.getByText('Evaluation Result')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    const teachingEffectivenessSection = screen
      .getByText('I. Teaching effectiveness (40%)')
      .closest('section')
    expect(teachingEffectivenessSection).not.toBeNull()
    expect(
      within(teachingEffectivenessSection as HTMLElement).queryByRole('columnheader', {
        name: 'Type',
      }),
    ).not.toBeInTheDocument()
    expect(
      within(teachingEffectivenessSection as HTMLElement).queryByRole('columnheader', {
        name: 'Responses',
      }),
    ).not.toBeInTheDocument()
    expect(
      within(teachingEffectivenessSection as HTMLElement).getByRole('columnheader', {
        name: 'Score',
      }),
    ).toBeInTheDocument()
    expect(
      within(teachingEffectivenessSection as HTMLElement).getByRole('columnheader', {
        name: 'Rating',
      }),
    ).toBeInTheDocument()
    expect(
      within(teachingEffectivenessSection as HTMLElement).getByText('Section Rating Average'),
    ).toBeInTheDocument()
    const overallEvaluationScoreCell = screen.getByText('Overall Evaluation Score').closest('td')
    expect(overallEvaluationScoreCell).toHaveClass('text-right')

    await selectOptionByLabel(user, 'Evaluation Source', 'Dept. Head')
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
  })

  it('renders the department name inside the report header below the faculty name', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<FacultyDirectoryPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )

    const reportHeader = screen.getByText('Faculty Name').closest('header')

    expect(reportHeader).not.toBeNull()
    expect(
      within(reportHeader as HTMLElement).getByText('College of Computer Studies'),
    ).toBeInTheDocument()
  })

  it('disables Generate Report when the selected faculty filters resolve to an empty template-detail report', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    mockUseFacultyDirectoryDetail.mockImplementation(
      (
        facultyUserId: number | null,
        params?: { evaluation_source?: AnalysisResultEvaluatorSource },
      ) => {
        if (facultyUserId == null) {
          return {
            data: undefined,
            isPending: false,
            isError: false,
            isFetching: false,
            error: null,
          }
        }

        const result = buildDetailResult(facultyUserId, params?.evaluation_source)
        if (result.data) {
          result.data.report.empty_state = {
            is_empty: true,
            reason: 'no_results_for_filter',
          }
          result.data.report.collections.sections = []
          result.data.report.summary.respondents_count = 0
        }
        return result
      },
    )

    renderWithQueryClient(<FacultyDirectoryPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )

    expect(
      await screen.findByText('No detailed report is available for these filters'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Report' })).toBeDisabled()
  })

  it('clears stale faculty report content and shows a loading shell while detail filters refetch', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    mockUseFacultyDirectoryDetail.mockImplementation(
      (
        facultyUserId: number | null,
        params?: { evaluation_source?: AnalysisResultEvaluatorSource },
      ) => {
        if (facultyUserId == null) {
          return {
            data: undefined,
            isPending: false,
            isError: false,
            isFetching: false,
            error: null,
          }
        }

        if (params?.evaluation_source === 'student') {
          return {
            data: undefined,
            isPending: false,
            isError: false,
            isFetching: true,
            error: null,
          }
        }

        return buildDetailResult(facultyUserId, params?.evaluation_source)
      },
    )

    renderWithQueryClient(<FacultyDirectoryPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )

    expect(await screen.findByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()

    await selectOptionByLabel(user, 'Evaluation Source', 'Students')

    expect(await screen.findByText('Loading the faculty evaluation report.')).toBeInTheDocument()
    expect(screen.queryByText('Dr. Alexander Y. Bucol')).not.toBeInTheDocument()
    expect(screen.queryByText('Open-Ended Questions')).not.toBeInTheDocument()
  })

  it('redirects Generate Report to Reports Center step 3 with a report-context token', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<FacultyDirectoryPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
      }),
    )
    await screen.findByRole('heading', { name: 'Evaluation Report' })

    await user.click(screen.getByRole('button', { name: 'Generate Report' }))

    await waitFor(() => {
      expect(window.location.search).toContain('view=reports_center')
      expect(window.location.search).toContain('report_context_token=faculty-directory-14-report')
    })
  })
})
