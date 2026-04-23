import { apiClient } from '@/api/client'
import type {
  AnalysisResultEmptyState,
  AnalysisResultEvaluatorSource,
  AnalysisResultEvaluatorSourceState,
  AnalysisResultPeriodMetadata,
} from '@/api/evaluations/analysis'

export type DepartmentHeadAISuggestionScopeMode = 'self' | 'faculty'
export type FacultyAISuggestionScopeMode = 'self'
export type AISuggestionSavedRunStatus = 'active' | 'archived'
export type AISuggestionSavedRunStatusFilter = 'all' | AISuggestionSavedRunStatus
export type DepartmentHeadAISuggestionsListScope = 'all' | DepartmentHeadAISuggestionScopeMode

export type AISuggestionItem = {
  title: string
  description: string
}

export type AISuggestionResult = {
  summary: string
  key_takeaway: string
  confidence_percentage: number
  strengths: AISuggestionItem[]
  growth_areas: AISuggestionItem[]
  suggestions: AISuggestionItem[]
}

export type AISuggestionsSavedSuggestionRef = {
  id: number
  generated_at: string
}

export type DepartmentHeadAISuggestionsScopeMetadata = {
  mode: DepartmentHeadAISuggestionScopeMode
  faculty_id: number
  faculty_name: string
}

export type DepartmentHeadAISuggestionsGeneratePayload = {
  scope: DepartmentHeadAISuggestionScopeMode
  period_id?: number
  timeframe_id?: number
  school_year_label?: string
  semester?: string
  assessment_period?: string
  faculty_id?: number
  evaluator_source?: AnalysisResultEvaluatorSource
  confirm_regenerate?: boolean
}

export type DepartmentHeadAISuggestionsReadinessParams = {
  scope: DepartmentHeadAISuggestionScopeMode
  period_id?: number
  timeframe_id?: number
  school_year_label?: string
  semester?: string
  assessment_period?: string
  faculty_id?: number
  evaluator_source?: AnalysisResultEvaluatorSource
}

export type DepartmentHeadAISuggestionsGenerateResponse = {
  scope: DepartmentHeadAISuggestionsScopeMetadata
  period: AnalysisResultPeriodMetadata
  respondent_count: number
  filter_context_label: string
  evaluator_source: AnalysisResultEvaluatorSourceState
  empty_state: AnalysisResultEmptyState
  suggestion_result: AISuggestionResult | null
  saved_suggestion: AISuggestionsSavedSuggestionRef | null
}

export type DepartmentHeadAISuggestionsReadinessResponse = {
  scope: DepartmentHeadAISuggestionsScopeMetadata
  period: AnalysisResultPeriodMetadata
  respondent_count: number
  filter_context_label: string
  evaluator_source: AnalysisResultEvaluatorSourceState
  empty_state: AnalysisResultEmptyState
}

export type FacultyAISuggestionsScopeMetadata = {
  mode: FacultyAISuggestionScopeMode
  faculty_id: number
  faculty_name: string
}

export type FacultyAISuggestionsReadinessParams = {
  period_id?: number
  timeframe_id?: number
  school_year_label?: string
  semester?: string
  assessment_period?: string
  subject_id?: number
  evaluator_source?: AnalysisResultEvaluatorSource
}

export type FacultyAISuggestionsGeneratePayload = {
  period_id?: number
  timeframe_id?: number
  school_year_label?: string
  semester?: string
  assessment_period?: string
  subject_id?: number
  evaluator_source?: AnalysisResultEvaluatorSource
  confirm_regenerate?: boolean
}

export type AnalysisSubjectOption = {
  subject_id: number
  subject_code: string | null
  subject_name: string
}

export type FacultyAISuggestionsGenerateResponse = {
  scope: FacultyAISuggestionsScopeMetadata
  period: AnalysisResultPeriodMetadata
  selected_subject: AnalysisSubjectOption | null
  respondent_count: number
  filter_context_label: string
  evaluator_source: AnalysisResultEvaluatorSourceState
  empty_state: AnalysisResultEmptyState
  suggestion_result: AISuggestionResult | null
  saved_suggestion: AISuggestionsSavedSuggestionRef | null
}

export type FacultyAISuggestionsReadinessResponse = {
  scope: FacultyAISuggestionsScopeMetadata
  period: AnalysisResultPeriodMetadata
  selected_subject: AnalysisSubjectOption | null
  respondent_count: number
  filter_context_label: string
  evaluator_source: AnalysisResultEvaluatorSourceState
  empty_state: AnalysisResultEmptyState
}

export type DepartmentHeadAISuggestionFacultyOption = {
  faculty_id: number
  faculty_name: string
}

export type DepartmentHeadAISuggestionFacultyOptionsResponse = {
  items: DepartmentHeadAISuggestionFacultyOption[]
}

export type AISuggestionSavedRunSummary = {
  id: number
  status: AISuggestionSavedRunStatus
  generated_at: string
  archived_at: string | null
  scope: DepartmentHeadAISuggestionsScopeMetadata
  period: AnalysisResultPeriodMetadata
  selected_subject: AnalysisSubjectOption | null
  respondent_count: number
  filter_context_label: string
  evaluator_source: AnalysisResultEvaluatorSourceState
  summary: string
  confidence_percentage: number
  can_archive: boolean
  can_delete: boolean
}

export type AISuggestionSavedRunDetail = {
  id: number
  status: AISuggestionSavedRunStatus
  generated_at: string
  archived_at: string | null
  model_name: string
  scope: DepartmentHeadAISuggestionsScopeMetadata
  period: AnalysisResultPeriodMetadata
  selected_subject: AnalysisSubjectOption | null
  respondent_count: number
  filter_context_label: string
  evaluator_source: AnalysisResultEvaluatorSourceState
  empty_state: AnalysisResultEmptyState
  suggestion_result: AISuggestionResult
  can_archive: boolean
  can_delete: boolean
}

export type AISuggestionSavedRunPagination = {
  page: number
  page_size: number
  total_items: number
  total_pages: number
}

export type AISuggestionSavedRunListResponse = {
  data: AISuggestionSavedRunSummary[]
  pagination: AISuggestionSavedRunPagination
  filters: {
    status: AISuggestionSavedRunStatusFilter
    scope?: DepartmentHeadAISuggestionsListScope | null
  }
}

export type FacultyAISuggestionRunsListParams = {
  page?: number
  page_size?: number
  status?: AISuggestionSavedRunStatusFilter
}

export type DepartmentHeadAISuggestionRunsListParams = FacultyAISuggestionRunsListParams & {
  scope?: DepartmentHeadAISuggestionsListScope
}

function resolveFilename(disposition: string | undefined, fallback: string): string {
  if (!disposition) return fallback
  const match = disposition.match(/filename="?([^";]+)"?/i)
  return match?.[1] ?? fallback
}

export async function listDepartmentHeadAISuggestionFacultyOptions(): Promise<DepartmentHeadAISuggestionFacultyOptionsResponse> {
  const response = await apiClient.get<DepartmentHeadAISuggestionFacultyOptionsResponse>(
    '/api/v1/evaluations/ai-suggestions/department-head/faculty-options',
  )
  return response.data
}

export async function listFacultyAISuggestionRuns(
  params: FacultyAISuggestionRunsListParams,
): Promise<AISuggestionSavedRunListResponse> {
  const response = await apiClient.get<AISuggestionSavedRunListResponse>(
    '/api/v1/evaluations/ai-suggestions/faculty/runs',
    { params },
  )
  return response.data
}

export async function getFacultyAISuggestionsReadiness(
  params: FacultyAISuggestionsReadinessParams,
): Promise<FacultyAISuggestionsReadinessResponse> {
  const response = await apiClient.get<FacultyAISuggestionsReadinessResponse>(
    '/api/v1/evaluations/ai-suggestions/faculty/readiness',
    { params },
  )
  return response.data
}

export async function getFacultyAISuggestionRun(
  runId: number,
): Promise<AISuggestionSavedRunDetail> {
  const response = await apiClient.get<AISuggestionSavedRunDetail>(
    `/api/v1/evaluations/ai-suggestions/faculty/runs/${runId}`,
  )
  return response.data
}

export async function archiveFacultyAISuggestionRun(
  runId: number,
): Promise<AISuggestionSavedRunDetail> {
  const response = await apiClient.post<AISuggestionSavedRunDetail>(
    `/api/v1/evaluations/ai-suggestions/faculty/runs/${runId}/archive`,
  )
  return response.data
}

export async function deleteFacultyAISuggestionRun(runId: number): Promise<void> {
  await apiClient.delete(`/api/v1/evaluations/ai-suggestions/faculty/runs/${runId}`)
}

export async function exportFacultyAISuggestionRunPdf(runId: number): Promise<{
  blob: Blob
  filename: string
}> {
  const response = await apiClient.get(
    `/api/v1/evaluations/ai-suggestions/faculty/runs/${runId}/export/pdf`,
    { responseType: 'blob' },
  )
  const filename = resolveFilename(
    response.headers['content-disposition'],
    `ai-suggestions-faculty-${runId}.pdf`,
  )
  return { blob: response.data, filename }
}

export async function listDepartmentHeadAISuggestionRuns(
  params: DepartmentHeadAISuggestionRunsListParams,
): Promise<AISuggestionSavedRunListResponse> {
  const response = await apiClient.get<AISuggestionSavedRunListResponse>(
    '/api/v1/evaluations/ai-suggestions/department-head/runs',
    { params },
  )
  return response.data
}

export async function getDepartmentHeadAISuggestionsReadiness(
  params: DepartmentHeadAISuggestionsReadinessParams,
): Promise<DepartmentHeadAISuggestionsReadinessResponse> {
  const response = await apiClient.get<DepartmentHeadAISuggestionsReadinessResponse>(
    '/api/v1/evaluations/ai-suggestions/department-head/readiness',
    { params },
  )
  return response.data
}

export async function getDepartmentHeadAISuggestionRun(
  runId: number,
): Promise<AISuggestionSavedRunDetail> {
  const response = await apiClient.get<AISuggestionSavedRunDetail>(
    `/api/v1/evaluations/ai-suggestions/department-head/runs/${runId}`,
  )
  return response.data
}

export async function archiveDepartmentHeadAISuggestionRun(
  runId: number,
): Promise<AISuggestionSavedRunDetail> {
  const response = await apiClient.post<AISuggestionSavedRunDetail>(
    `/api/v1/evaluations/ai-suggestions/department-head/runs/${runId}/archive`,
  )
  return response.data
}

export async function deleteDepartmentHeadAISuggestionRun(runId: number): Promise<void> {
  await apiClient.delete(`/api/v1/evaluations/ai-suggestions/department-head/runs/${runId}`)
}

export async function exportDepartmentHeadAISuggestionRunPdf(runId: number): Promise<{
  blob: Blob
  filename: string
}> {
  const response = await apiClient.get(
    `/api/v1/evaluations/ai-suggestions/department-head/runs/${runId}/export/pdf`,
    { responseType: 'blob' },
  )
  const filename = resolveFilename(
    response.headers['content-disposition'],
    `ai-suggestions-department-head-${runId}.pdf`,
  )
  return { blob: response.data, filename }
}

export async function generateDepartmentHeadAISuggestions(
  payload: DepartmentHeadAISuggestionsGeneratePayload,
): Promise<DepartmentHeadAISuggestionsGenerateResponse> {
  const response = await apiClient.post<DepartmentHeadAISuggestionsGenerateResponse>(
    '/api/v1/evaluations/ai-suggestions/department-head/generate',
    payload,
  )
  return response.data
}

export async function generateFacultyAISuggestions(
  payload: FacultyAISuggestionsGeneratePayload,
): Promise<FacultyAISuggestionsGenerateResponse> {
  const response = await apiClient.post<FacultyAISuggestionsGenerateResponse>(
    '/api/v1/evaluations/ai-suggestions/faculty/generate',
    payload,
  )
  return response.data
}
