import { http, HttpResponse, type HttpHandler } from 'msw'

import type {
  AnalysisResultEvaluatorSource,
  FacultyTemplateDetailResponse,
} from '@/api/evaluations/analysis'
import type {
  FacultyDirectoryDetailResponse,
  FacultyDirectoryListResponse,
  FacultyDirectoryResolvedReportContext,
} from '@/api/evaluations/faculty-directory'
import { getTestApiBase } from '@/test/api'
import { createDefaultFacultyAnalysisTemplateDetail } from '@/test/api/evaluations'

type FacultyDirectoryMockFaculty = {
  faculty_user_id: number
  faculty_id: string
  full_name: string
  department_name: string
  university_name: string
  latest_evaluation_score: number
}

const API_BASE_URL = getTestApiBase()

const FACULTY_DIRECTORY_FACULTY: FacultyDirectoryMockFaculty[] = [
  {
    faculty_user_id: 11,
    faculty_id: 'UCLM-FAC-001',
    full_name: 'Dr. Alexander Y. Bucol',
    department_name: 'College of Computer Studies',
    university_name: 'University of Cebu Lapu-Lapu and Mandaue',
    latest_evaluation_score: 0.842,
  },
  {
    faculty_user_id: 14,
    faculty_id: 'UCLM-FAC-004',
    full_name: 'Engr. Virginia Verdun',
    department_name: 'College of Computer Studies',
    university_name: 'University of Cebu Lapu-Lapu and Mandaue',
    latest_evaluation_score: 0.817,
  },
  {
    faculty_user_id: 19,
    faculty_id: 'UCLM-FAC-009',
    full_name: 'Prof. Analou Cag-Ong',
    department_name: 'College of Computer Studies',
    university_name: 'University of Cebu Lapu-Lapu and Mandaue',
    latest_evaluation_score: 0.806,
  },
  {
    faculty_user_id: 24,
    faculty_id: 'UCLM-FAC-011',
    full_name: 'Ariana Morales',
    department_name: 'Education and Communication',
    university_name: 'University of Cebu Lapu-Lapu and Mandaue',
    latest_evaluation_score: 0.714,
  },
]

const FACULTY_DIRECTORY_SUBJECTS = [
  { subject_id: 77, subject_code: 'CS-401', subject_name: 'Distributed Systems' },
  { subject_id: 78, subject_code: 'CS-450', subject_name: 'Software Architecture' },
]

function cloneFacultyTemplateDetail(): FacultyTemplateDetailResponse {
  return JSON.parse(
    JSON.stringify(createDefaultFacultyAnalysisTemplateDetail()),
  ) as FacultyTemplateDetailResponse
}

function resolveFacultyDirectoryDetailSource(value: string | null): AnalysisResultEvaluatorSource {
  if (value === 'student') {
    return 'student'
  }
  if (value === 'department_head') {
    return 'department_head'
  }
  return 'combined'
}

function createFacultyDirectoryListResponse(
  search: string,
  departmentId: number | null,
  page: number,
  pageSize: number,
): FacultyDirectoryListResponse {
  const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const available_departments = Array.from(
    new Map(
      FACULTY_DIRECTORY_FACULTY.map((faculty, index) => [
        faculty.department_name,
        {
          department_id: index + 1,
          department_name: faculty.department_name,
        },
      ]),
    ).values(),
  ).sort((left, right) => left.department_name.localeCompare(right.department_name))
  const departmentNameById = new Map(
    available_departments.map((department) => [
      department.department_id,
      department.department_name,
    ]),
  )
  const selectedDepartmentName = departmentId != null ? departmentNameById.get(departmentId) : null
  const filtered = FACULTY_DIRECTORY_FACULTY.filter((item) => {
    if (selectedDepartmentName && item.department_name !== selectedDepartmentName) {
      return false
    }
    if (tokens.length === 0) {
      return true
    }
    const haystack = `${item.faculty_id} ${item.full_name} ${item.department_name}`.toLowerCase()
    return tokens.every((token) => haystack.includes(token))
  })
  const total_items = filtered.length
  const total_pages = total_items === 0 ? 0 : Math.ceil(total_items / pageSize)
  const currentPage = total_pages === 0 ? 1 : Math.min(Math.max(page, 1), total_pages)
  const startIndex = (currentPage - 1) * pageSize

  return {
    items: filtered.slice(startIndex, startIndex + pageSize).map((faculty) => ({
      faculty_user_id: faculty.faculty_user_id,
      faculty_id: faculty.faculty_id,
      full_name: faculty.full_name,
      department: faculty.department_name,
      latest_evaluation_score: faculty.latest_evaluation_score,
      latest_evaluation_period: {
        period_id: 301,
        academic_year_id: 2,
        semester_id: 5,
        academic_year_label: '2025 - 2026',
        semester_label: '2nd Semester',
        assessment_period: 'final',
        assessment_period_label: 'Final',
      },
    })),
    available_departments,
    pagination: {
      page: currentPage,
      page_size: pageSize,
      total_items,
      total_pages,
    },
  }
}

function createFacultyDirectoryDetailResponse(
  facultyUserId: number,
  evaluationSource: AnalysisResultEvaluatorSource,
  subjectId: number | null,
): FacultyDirectoryDetailResponse | null {
  const faculty = FACULTY_DIRECTORY_FACULTY.find((item) => item.faculty_user_id === facultyUserId)
  if (!faculty) {
    return null
  }

  const report = cloneFacultyTemplateDetail()
  report.evaluator_source.selected = evaluationSource
  report.subject_options = FACULTY_DIRECTORY_SUBJECTS

  if (evaluationSource === 'student') {
    report.collections.sections = report.collections.sections.filter(
      (section) => section.evaluator_source === 'student',
    )
    report.summary.respondents_count = 27
    report.summary.overall_evaluation_score = 0.874
    report.summary.overall_numerical_score = 0.874
    report.summary.qualitative_score = 0.91
    report.selected_subject_id = subjectId ?? 77
  } else if (evaluationSource === 'department_head') {
    report.collections.sections = report.collections.sections.filter(
      (section) => section.evaluator_source === 'department_head',
    )
    report.summary.respondents_count = 1
    report.summary.overall_evaluation_score = 0.781
    report.summary.overall_numerical_score = 0.781
    report.summary.qualitative_score = 0.78
    report.selected_subject_id = null
  } else {
    report.summary.respondents_count = 28
    report.summary.overall_evaluation_score = faculty.latest_evaluation_score
    report.summary.overall_numerical_score = faculty.latest_evaluation_score
    report.summary.qualitative_score = 0.81
    report.selected_subject_id = subjectId
  }

  return {
    faculty_info: {
      faculty_user_id: faculty.faculty_user_id,
      faculty_id: faculty.faculty_id,
      full_name: faculty.full_name,
      department_name: faculty.department_name,
      university_name: faculty.university_name,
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
      subjects: FACULTY_DIRECTORY_SUBJECTS,
    },
    default_values: {
      academic_year_id: 2,
      semester_id: 5,
      period_id: 301,
      evaluation_source: evaluationSource,
      subject_id: report.selected_subject_id,
    },
    respondent_count: report.summary.respondents_count,
    rating_legend: [
      { label: 'Excellent', range: '4.20 - 5.00' },
      { label: 'Very Satisfactory', range: '3.40 - 4.19' },
      { label: 'Satisfactory', range: '2.60 - 3.39' },
      { label: 'Not Bad', range: '1.80 - 2.59' },
      { label: 'Need Improvement', range: '1.00 - 1.79' },
    ],
    report,
  }
}

export function createFacultyDirectoryResolvedContext(
  token: string,
): FacultyDirectoryResolvedReportContext | null {
  if (token === 'test-token') {
    return {
      report_type: 'summary',
      scope: 'self',
      academic_year: '2025-2026',
      semester: 'second-semester',
      period: 'final',
      evaluation_source: 'combined',
      subject: 'CS-401',
      department_name: 'College of Computer Studies',
      faculty_user_id: 11,
      faculty_id: 'UCLM-FAC-001',
      faculty_name: 'Dr. Alexander Y. Bucol',
      origin: 'faculty_directory',
    }
  }

  if (token.startsWith('faculty-directory-')) {
    const facultyId = Number(token.replace('faculty-directory-', '').replace('-report', ''))
    const faculty = FACULTY_DIRECTORY_FACULTY.find((item) => item.faculty_user_id === facultyId)
    if (!faculty) {
      return null
    }

    return {
      report_type: 'summary',
      scope: 'self',
      academic_year: '2025-2026',
      semester: 'second-semester',
      period: 'final',
      evaluation_source: 'combined',
      subject: null,
      department_name: faculty.department_name,
      faculty_user_id: faculty.faculty_user_id,
      faculty_id: faculty.faculty_id,
      faculty_name: faculty.full_name,
      origin: 'faculty_directory',
    }
  }

  return null
}

export function createFacultyDirectoryMswHandlers(): HttpHandler[] {
  return [
    http.get(`${API_BASE_URL}/api/v1/faculty-directory`, ({ request }) => {
      const url = new URL(request.url)
      const search = url.searchParams.get('search') ?? ''
      const departmentId = Number(url.searchParams.get('department_id') ?? '')
      const page = Number(url.searchParams.get('page') ?? '1')
      const pageSize = Number(url.searchParams.get('page_size') ?? '5')

      return HttpResponse.json(
        createFacultyDirectoryListResponse(
          search,
          Number.isFinite(departmentId) ? departmentId : null,
          Number.isFinite(page) ? page : 1,
          Number.isFinite(pageSize) ? pageSize : 5,
        ),
        { status: 200 },
      )
    }),
    http.get(`${API_BASE_URL}/api/v1/faculty-directory/report-context`, ({ request }) => {
      const url = new URL(request.url)
      const token = url.searchParams.get('token') ?? ''
      const payload = createFacultyDirectoryResolvedContext(token)
      if (!payload) {
        return HttpResponse.json(
          {
            error: {
              code: 'INVALID_REPORT_CONTEXT_TOKEN',
              message: 'The faculty-directory report context is invalid or expired.',
            },
          },
          { status: 404 },
        )
      }
      return HttpResponse.json(payload, { status: 200 })
    }),
    http.get(`${API_BASE_URL}/api/v1/faculty-directory/:facultyId`, ({ request, params }) => {
      const facultyId = Number(params.facultyId)
      const url = new URL(request.url)
      const evaluationSource = resolveFacultyDirectoryDetailSource(
        url.searchParams.get('evaluation_source'),
      )
      const subjectIdParam = url.searchParams.get('subject_id')
      const subjectId = subjectIdParam && subjectIdParam.length > 0 ? Number(subjectIdParam) : null
      const payload = createFacultyDirectoryDetailResponse(
        facultyId,
        evaluationSource,
        Number.isFinite(subjectId ?? NaN) ? subjectId : null,
      )
      if (!payload) {
        return HttpResponse.json(
          {
            error: {
              code: 'FACULTY_DIRECTORY_NOT_FOUND',
              message: 'The selected faculty member is not available in your faculty directory.',
            },
          },
          { status: 404 },
        )
      }
      return HttpResponse.json(payload, { status: 200 })
    }),
    http.post(
      `${API_BASE_URL}/api/v1/faculty-directory/:facultyId/generate-report-context`,
      ({ params }) => {
        const facultyId = Number(params.facultyId)
        return HttpResponse.json(
          {
            report_context_token: `faculty-directory-${facultyId}-report`,
            redirect_url_to_reports_center_step_3: `?view=reports_center&report_context_token=faculty-directory-${facultyId}-report`,
          },
          { status: 200 },
        )
      },
    ),
  ]
}
