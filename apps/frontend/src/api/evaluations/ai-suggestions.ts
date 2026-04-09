import { apiClient } from '@/api/client'
import type {
  AnalysisResultEmptyState,
  AnalysisResultEvaluatorSource,
  AnalysisResultEvaluatorSourceState,
  AnalysisResultPeriodMetadata,
} from '@/api/evaluations/analysis'

export type DepartmentHeadAISuggestionScopeMode = 'self' | 'faculty'
export type FacultyAISuggestionScopeMode = 'self'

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

export type DepartmentHeadAISuggestionsScopeMetadata = {
  mode: DepartmentHeadAISuggestionScopeMode
  faculty_id: number
  faculty_name: string
}

export type DepartmentHeadAISuggestionsGeneratePayload = {
  scope: DepartmentHeadAISuggestionScopeMode
  period_id: number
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
}

export type FacultyAISuggestionsScopeMetadata = {
  mode: FacultyAISuggestionScopeMode
  faculty_id: number
  faculty_name: string
}

export type FacultyAISuggestionsGeneratePayload = {
  period_id: number
  subject_id?: number
  evaluator_source?: AnalysisResultEvaluatorSource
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
}

export type DepartmentHeadAISuggestionFacultyOption = {
  faculty_id: number
  faculty_name: string
}

export type DepartmentHeadAISuggestionFacultyOptionsResponse = {
  items: DepartmentHeadAISuggestionFacultyOption[]
}

export async function listDepartmentHeadAISuggestionFacultyOptions(): Promise<DepartmentHeadAISuggestionFacultyOptionsResponse> {
  const response = await apiClient.get<DepartmentHeadAISuggestionFacultyOptionsResponse>(
    '/api/v1/evaluations/ai-suggestions/department-head/faculty-options',
  )
  return response.data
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
