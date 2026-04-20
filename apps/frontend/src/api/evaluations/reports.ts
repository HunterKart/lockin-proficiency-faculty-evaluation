import { apiClient } from '@/api/client'
import type {
  AnalysisResultEmptyState,
  AnalysisResultEvaluatorSourceState,
  AnalysisResultPeriodMetadata,
  AnalysisResultWarningState,
  AnalysisTemplateDetailCollections,
  AnalysisTemplateDetailSummary,
} from '@/api/evaluations/analysis'

export type ReportType = 'summary' | 'data_export'
export type ReportScope = 'self' | 'department' | 'university'
export type ReportEvaluationSource = 'combined' | 'students' | 'department_head'
export type ReportSemester = 'first-semester' | 'second-semester' | 'summer'
export type ReportAssessmentPeriod = 'midterm' | 'final'

export type ReportOption = {
  value: string
  label: string
  available: boolean
  disabled_reason?: string | null
}

export type ReportTimeframeMap = {
  academic_years: ReportOption[]
  semesters: Record<string, ReportOption[]>
  periods: Record<string, Record<string, ReportOption[]>>
}

export type ReportAvailableSourcesResponse = {
  combined: boolean
  students: boolean
  department_head: boolean
}

export type ReportSubjectOption = {
  value: string
  label: string
  code?: string | null
  name?: string | null
}

export type ReportAvailableSubjectsResponse = {
  subjects: ReportSubjectOption[]
}

export type ReportDepartmentOption = {
  value: string
  label: string
  available: boolean
  disabled_reason?: string | null
}

export type ReportAvailableDepartmentsResponse = {
  departments: ReportDepartmentOption[]
}

export type ReportAvailableTimeframesParams = {
  scope: ReportScope
  faculty_user_id?: number
  department_id?: number
  all_departments?: boolean
}

export type ReportAvailableSourcesParams = ReportAvailableTimeframesParams & {
  academic_year: string
  semester?: ReportSemester
  period?: ReportAssessmentPeriod
}

export type ReportAvailableSubjectsParams = {
  academic_year: string
  semester?: ReportSemester
  period?: ReportAssessmentPeriod
  source: ReportEvaluationSource
  faculty_user_id?: number
}

export type ReportAvailableDepartmentsParams = {
  academic_year?: string
  semester?: ReportSemester
  period?: ReportAssessmentPeriod
}

export type GenerateReportPayload = {
  report_type: ReportType
  scope: ReportScope
  academic_year: string
  semester?: ReportSemester
  period?: ReportAssessmentPeriod
  source: ReportEvaluationSource
  department_id?: number
  all_departments?: boolean
  faculty_user_id?: number
  subjects?: string[]
  include_open_ended?: boolean
}

export type ReportSummaryPreviewRequest = {
  scope: ReportScope
  academic_year: string
  semester?: ReportSemester
  period?: ReportAssessmentPeriod
  source: ReportEvaluationSource
  department_id?: number
  all_departments?: boolean
  faculty_user_id?: number
  subjects?: string[]
}

export type ReportRatingLegendItem = {
  label: string
  range: string
  tone: string
}

export type ReportSummaryPreviewIdentity = {
  label: string
  value: string
  subtext?: string | null
}

export type ReportSummaryPreviewTemplateDetail = {
  period: AnalysisResultPeriodMetadata
  evaluator_source: AnalysisResultEvaluatorSourceState
  incomplete_result_warning: AnalysisResultWarningState
  empty_state: AnalysisResultEmptyState
  summary: AnalysisTemplateDetailSummary
  collections: AnalysisTemplateDetailCollections
  selected_subject_id: number | null
}

export type ReportSummaryPreviewPeriod = {
  timeframe_id?: number
  period_id: number | null
  title: string
  template_detail: ReportSummaryPreviewTemplateDetail
}

export type ReportSummaryPreviewResponse = {
  university_name: string
  report_title: string
  identity: ReportSummaryPreviewIdentity
  legend: ReportRatingLegendItem[]
  periods: ReportSummaryPreviewPeriod[]
}

function normalizeBlob(payload: unknown, contentType: string): Blob {
  if (payload instanceof Blob) {
    return payload
  }

  if (payload instanceof ArrayBuffer) {
    return new Blob([payload], { type: contentType })
  }

  if (ArrayBuffer.isView(payload)) {
    const bytes = new Uint8Array(payload.byteLength)
    bytes.set(new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength))
    return new Blob([bytes], { type: contentType })
  }

  return new Blob([payload == null ? '' : String(payload)], { type: contentType })
}

function buildQuery(params: Record<string, unknown>): Record<string, string> {
  const query: Record<string, string> = {}

  Object.entries(params).forEach(([key, value]) => {
    if (typeof value === 'number') {
      query[key] = String(value)
      return
    }
    if (typeof value === 'boolean') {
      query[key] = value ? 'true' : 'false'
      return
    }
    if (typeof value === 'string' && value.length > 0) {
      query[key] = value
    }
  })

  return query
}

function resolveFilename(disposition: string | undefined, fallback: string): string {
  if (!disposition) return fallback
  const match = disposition.match(/filename="?([^";]+)"?/i)
  return match?.[1] ?? fallback
}

export async function getAvailableReportTimeframes(
  params: ReportAvailableTimeframesParams,
): Promise<ReportTimeframeMap> {
  const response = await apiClient.get<ReportTimeframeMap>('/api/v1/reports/available-timeframes', {
    params: buildQuery(params),
  })
  return response.data
}

export async function getAvailableReportSources(
  params: ReportAvailableSourcesParams,
): Promise<ReportAvailableSourcesResponse> {
  const response = await apiClient.get<ReportAvailableSourcesResponse>(
    '/api/v1/reports/available-sources',
    {
      params: buildQuery(params),
    },
  )
  return response.data
}

export async function getAvailableReportSubjects(
  params: ReportAvailableSubjectsParams,
): Promise<ReportAvailableSubjectsResponse> {
  const response = await apiClient.get<ReportAvailableSubjectsResponse>(
    '/api/v1/reports/available-subjects',
    {
      params: buildQuery(params),
    },
  )
  return response.data
}

export async function getAvailableReportDepartments(
  params: ReportAvailableDepartmentsParams = {},
): Promise<ReportAvailableDepartmentsResponse> {
  const response = await apiClient.get<ReportAvailableDepartmentsResponse>(
    '/api/v1/reports/available-departments',
    {
      params: buildQuery(params),
    },
  )
  return response.data
}

export async function generateEvaluationReport(
  payload: GenerateReportPayload,
  options: { signal?: AbortSignal } = {},
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  const response = await apiClient.post('/api/v1/reports/generate', payload, {
    responseType: 'blob',
    signal: options.signal,
  })
  const extension = payload.report_type === 'summary' ? 'pdf' : 'xlsx'
  const fallback = `faculty-evaluation-report.${extension}`
  const filename = resolveFilename(response.headers['content-disposition'], fallback)
  const contentType =
    typeof response.headers['content-type'] === 'string'
      ? response.headers['content-type']
      : response.data?.type || 'application/octet-stream'
  return {
    blob: normalizeBlob(response.data, contentType),
    filename,
    contentType,
  }
}

export async function getEvaluationSummaryPreview(
  payload: ReportSummaryPreviewRequest,
): Promise<ReportSummaryPreviewResponse> {
  const response = await apiClient.post<ReportSummaryPreviewResponse>(
    '/api/v1/reports/summary-preview',
    payload,
  )
  return response.data
}
