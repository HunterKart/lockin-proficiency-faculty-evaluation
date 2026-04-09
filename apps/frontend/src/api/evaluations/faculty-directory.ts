import { apiClient } from '@/api/client'
import type {
  AnalysisDepartmentOption,
  AnalysisResultEvaluatorSource,
  AnalysisResultPeriodRecordMetadata,
  AnalysisSubjectOption,
  FacultyTemplateDetailResponse,
} from '@/api/evaluations/analysis'

export type FacultyDirectoryAcademicYearOption = {
  id: number | null
  scope_id: number | null
  label: string
}

export type FacultyDirectorySemesterOption = {
  id: number | null
  scope_id: number | null
  academic_year_id: number | null
  label: string
}

export type FacultyDirectoryPeriodOption = {
  period_id: number | null
  scope_id: number | null
  academic_year_id: number | null
  semester_id: number | null
  academic_year_label: string
  semester_label: string | null
  assessment_period: string | null
  assessment_period_label: string | null
}

export type FacultyDirectoryScopeOption = AnalysisResultPeriodRecordMetadata & {
  academic_year_id: number | null
  semester_id: number | null
}

export type FacultyDirectoryFilterOptions = {
  scopes: FacultyDirectoryScopeOption[]
  academic_years: FacultyDirectoryAcademicYearOption[]
  semesters: FacultyDirectorySemesterOption[]
  periods: FacultyDirectoryPeriodOption[]
  evaluation_sources: AnalysisResultEvaluatorSource[]
  subjects: AnalysisSubjectOption[]
}

export type FacultyDirectoryDefaultValues = {
  scope_id: number | null
  scope_level: 'period' | 'semester' | 'academic_year' | null
  academic_year_id: number | null
  semester_id: number | null
  period_id: number | null
  evaluation_source: AnalysisResultEvaluatorSource
  subject_id: number | null
}

export type FacultyDirectoryFacultyInfo = {
  faculty_user_id: number
  faculty_id: string
  full_name: string
  department_name: string | null
  university_name: string | null
}

export type FacultyDirectoryRatingLegendItem = {
  label: string
  range: string
}

export type FacultyDirectoryListPeriod = {
  scope_id: number | null
  scope_level: 'period' | 'semester' | 'academic_year' | null
  scope_label: string | null
  period_id: number | null
  academic_year_id: number | null
  semester_id: number | null
  academic_year_label: string
  semester_label: string | null
  assessment_period: string | null
  assessment_period_label: string | null
  details_available: boolean
  details_unavailable_reason: string | null
}

export type FacultyDirectoryListItem = {
  faculty_user_id: number
  faculty_id: string
  full_name: string
  department: string | null
  latest_evaluation_score: number | null
  latest_evaluation_period: FacultyDirectoryListPeriod | null
}

export type FacultyDirectoryListResponse = {
  items: FacultyDirectoryListItem[]
  available_departments: AnalysisDepartmentOption[]
  pagination: {
    page: number
    page_size: number
    total_items: number
    total_pages: number
  }
}

export type FacultyDirectoryDetailResponse = {
  faculty_info: FacultyDirectoryFacultyInfo
  filter_options: FacultyDirectoryFilterOptions
  default_values: FacultyDirectoryDefaultValues
  respondent_count: number
  rating_legend: FacultyDirectoryRatingLegendItem[]
  report: FacultyTemplateDetailResponse
}

export type FacultyDirectoryListParams = {
  search?: string
  department_id?: number
  page?: number
  page_size?: number
}

export type FacultyDirectoryDetailParams = {
  scope_id?: number
  academic_year_id?: number
  semester_id?: number
  period_id?: number
  evaluation_source?: AnalysisResultEvaluatorSource
  subject_id?: number
}

export type FacultyDirectoryGenerateReportContextPayload = {
  scope_id?: number
  scope_level?: 'period' | 'semester' | 'academic_year'
  academic_year_id?: number
  semester_id?: number
  period_id?: number
  evaluation_source: AnalysisResultEvaluatorSource
  subject_id?: number
}

export type FacultyDirectoryGenerateReportContextResponse = {
  report_context_token: string
  redirect_url_to_reports_center_step_3: string
}

export type FacultyDirectoryResolvedReportContext = {
  report_type: 'summary'
  scope: 'self'
  scope_id?: number | null
  scope_level?: 'period' | 'semester' | 'academic_year' | null
  scope_label?: string | null
  academic_year: string
  semester: string
  period: string
  evaluation_source: 'combined' | 'students' | 'department_head'
  subject?: string | null
  department_name?: string | null
  faculty_id: string
  faculty_name: string
  origin: 'faculty_directory'
}

function buildQuery(
  params: FacultyDirectoryListParams | FacultyDirectoryDetailParams = {},
): Record<string, string> {
  const query: Record<string, string> = {}

  Object.entries(params).forEach(([key, value]) => {
    if (typeof value === 'number') {
      query[key] = String(value)
      return
    }
    if (typeof value === 'string' && value.length > 0) {
      query[key] = value
    }
  })

  return query
}

export async function listFacultyDirectory(
  params: FacultyDirectoryListParams = {},
): Promise<FacultyDirectoryListResponse> {
  const response = await apiClient.get<FacultyDirectoryListResponse>('/api/v1/faculty-directory', {
    params: buildQuery(params),
  })
  return response.data
}

export async function getFacultyDirectoryDetail(
  facultyUserId: number,
  params: FacultyDirectoryDetailParams = {},
): Promise<FacultyDirectoryDetailResponse> {
  const response = await apiClient.get<FacultyDirectoryDetailResponse>(
    `/api/v1/faculty-directory/${facultyUserId}`,
    {
      params: buildQuery(params),
    },
  )
  return response.data
}

export async function generateFacultyDirectoryReportContext(
  facultyUserId: number,
  payload: FacultyDirectoryGenerateReportContextPayload,
): Promise<FacultyDirectoryGenerateReportContextResponse> {
  const response = await apiClient.post<FacultyDirectoryGenerateReportContextResponse>(
    `/api/v1/faculty-directory/${facultyUserId}/generate-report-context`,
    payload,
  )
  return response.data
}

export async function resolveFacultyDirectoryReportContext(
  token: string,
): Promise<FacultyDirectoryResolvedReportContext> {
  const response = await apiClient.get<FacultyDirectoryResolvedReportContext>(
    '/api/v1/faculty-directory/report-context',
    {
      params: { token },
    },
  )
  return response.data
}
