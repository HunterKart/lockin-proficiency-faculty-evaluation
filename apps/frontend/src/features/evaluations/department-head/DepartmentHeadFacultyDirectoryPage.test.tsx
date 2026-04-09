import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SESSION_QUERY_KEY, type SessionResponse } from '@/api/auth'
import type { AnalysisResultEvaluatorSource } from '@/api/evaluations/analysis'
import DepartmentHeadFacultyDirectoryPage from '@/features/evaluations/department-head/DepartmentHeadFacultyDirectoryPage'
import { createDefaultFacultyAnalysisTemplateDetail } from '@/test/api/evaluations'
import { createTestQueryClient, renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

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
    faculty_id: 'DMQ-HEAD-01',
    full_name: 'Ariana Navarro',
    department: 'College of Computer Studies',
    latest_evaluation_score: 0.812,
  },
] as const

function buildListResult(search?: string) {
  const tokens = (search ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  const items = FACULTY_ROWS.filter((item) => {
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
      available_departments: [],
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

describe('DepartmentHeadFacultyDirectoryPage', { timeout: 30_000 }, () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/?view=faculty_directory')

    mockUseFacultyDirectoryList.mockImplementation(
      (params?: { search?: string; department_id?: number }) => buildListResult(params?.search),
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
    mockUseGenerateFacultyDirectoryReportContext.mockImplementation(() => ({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
      error: null,
    }))
  })

  it('renders a search-only directory table for department heads', async () => {
    renderWithQueryClient(<DepartmentHeadFacultyDirectoryPage />)

    expect(screen.getByRole('heading', { name: 'Faculty Directory', level: 2 })).toBeInTheDocument()
    expect(screen.getByPlaceholderText("Search teacher's name...")).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Department/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Department' })).not.toBeInTheDocument()
    expect(await screen.findByText('UCLM-FAC-001')).toBeInTheDocument()
    expect(screen.getByText('Engr. Virginia Verdun')).toBeInTheDocument()
  })

  it('opens the live detail report and toggles subject visibility by source', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
      }),
    )

    expect(await screen.findByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()

    await selectOptionByLabel(user, 'Evaluation Source', 'Dept. Head')
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await selectOptionByLabel(user, 'Evaluation Source', 'Students')
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
  })

  it('lets department heads switch to the next template page in the faculty directory report', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
      }),
    )

    expect(await screen.findByText('Template 1 of 2')).toBeInTheDocument()
    expect(screen.getByText('Student Evaluation')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show next template section' }))

    expect(await screen.findByText('Template 2 of 2')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Department Head Evaluation', level: 3 }),
    ).toBeInTheDocument()
  })

  it('locks self faculty-directory reports to student-only results for department heads', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    const queryClient = createTestQueryClient()
    const session: SessionResponse = {
      userId: 21,
      role: 'department_head',
      tenantId: 1,
      redirectPath: '/department-head/dashboard',
    }
    queryClient.setQueryDefaults(SESSION_QUERY_KEY, {
      gcTime: Number.POSITIVE_INFINITY,
      staleTime: Number.POSITIVE_INFINITY,
    })
    queryClient.setQueryData(SESSION_QUERY_KEY, session)

    renderWithQueryClient(<DepartmentHeadFacultyDirectoryPage />, queryClient)

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Ariana Navarro/i,
      }),
    )

    const evaluationSource = await screen.findByRole('combobox', { name: 'Evaluation Source' })

    expect(evaluationSource).toHaveClass('pointer-events-none')
    expect(evaluationSource).toHaveTextContent('Students')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.queryByText('Department Head Evaluation')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Show next template section' }),
    ).not.toBeInTheDocument()
  })

  it('returns to the faculty directory and preserves the current search state', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<DepartmentHeadFacultyDirectoryPage />)
    await screen.findByText('Dr. Alexander Y. Bucol')

    await user.type(screen.getByPlaceholderText("Search teacher's name..."), 'Virginia')
    await screen.findByText('Engr. Virginia Verdun')

    await user.click(
      await screen.findByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
      }),
    )
    await screen.findByRole('heading', { name: 'Evaluation Report' })

    await user.click(screen.getByLabelText('Back to Faculty Directory'))

    expect(
      await screen.findByRole('heading', { name: 'Faculty Directory', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByPlaceholderText("Search teacher's name...")).toHaveValue('Virginia')
    await waitFor(() => {
      expect(screen.queryByText('Dr. Alexander Y. Bucol')).not.toBeInTheDocument()
    })
  })
})
