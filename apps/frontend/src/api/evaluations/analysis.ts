import { apiClient } from '@/api/client'

export type AnalysisRunStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'completed_partial'
  | 'failed'

export type AnalysisScoreComposition =
  | 'composite'
  | 'quantitative_only'
  | 'qualitative_only'
  | 'single_source_student'
  | 'single_source_department_head'

export type AnalysisSentimentLabel = 'positive' | 'neutral' | 'negative'
export type AnalysisResultEvaluatorSource = 'combined' | 'student' | 'department_head'
export type AnalysisResultUiEvaluatorSource = 'combined' | 'students' | 'dept_head'
export type AnalysisResultEmptyReason =
  | 'no_completed_run'
  | 'no_scope_results'
  | 'no_results_for_filter'
export type AnalysisResultDepartmentScope = 'department' | 'self'
export type AnalysisResultUniversityScope = 'university' | 'department'

export type AnalysisRunListItem = {
  id: number
  period_id: number
  period_label: string
  school_year_label: string
  semester: string
  assessment_period: string
  status: AnalysisRunStatus
  triggered_at: string
  completed_at: string | null
  form_config_type: 'shared' | 'separate' | null
  score_composition: AnalysisScoreComposition | null
  can_rerun: boolean
  requires_explicit_escalation: boolean
}

export type AnalysisRunPagination = {
  page: number
  page_size: number
  total_items: number
  total_pages: number
}

export type AnalysisRunPage = {
  data: AnalysisRunListItem[]
  pagination: AnalysisRunPagination
}

export type AnalysisRunBatchSummary = {
  total: number
  pending: number
  in_progress: number
  completed: number
  skipped: number
  failed: number
}

export type AnalysisRunFallbackSummary = {
  response_gemini_count: number
  response_primary_fallback_count: number
  keyphrase_gemini_count: number
  keyphrase_primary_fallback_count: number
  total_fallback_count: number
}

export type AnalysisRunDetail = AnalysisRunListItem & {
  no_responses: boolean
  has_incomplete_results_warning: boolean
  batch_summary: AnalysisRunBatchSummary
  fallback_summary: AnalysisRunFallbackSummary
  error_count: number
  error_summary: Array<Record<string, unknown>>
}

export type AnalysisRunActionResponse = {
  run: AnalysisRunDetail
}

export type AnalysisResultPeriodMetadata = {
  period_id: number | null
  run_id: number | null
  period_label: string | null
  school_year_label: string | null
  semester: string | null
  assessment_period: string | null
  run_status: AnalysisRunStatus | null
}

export type AnalysisResultPeriodRecordMetadata = AnalysisResultPeriodMetadata & {
  assessment_period_label: string | null
}

export type AnalysisResultEvaluatorSourceState = {
  selected: AnalysisResultEvaluatorSource
  available: AnalysisResultEvaluatorSource[]
}

export type AnalysisResultWarningState = {
  has_warning: boolean
  run_status: AnalysisRunStatus | null
}

export type AnalysisResultEmptyState = {
  is_empty: boolean
  reason: AnalysisResultEmptyReason | null
}

export type CriterionScoreItem = {
  criterion_id: number
  criterion_title: string | null
  average_score: number
}

export type KeywordSummaryItem = {
  normalized_keyphrase: string
  frequency: number
  sentiment_label: AnalysisSentimentLabel | null
}

export type SentimentDistributionItem = {
  label: AnalysisSentimentLabel
  count: number
  percentage: number
}

export type FacultySubjectScoreItem = {
  subject_id: number
  subject_code: string | null
  subject_name: string
  overall_score: number | null
  quantitative_score_normalized: number | null
  score_composition: AnalysisScoreComposition
}

export type QualitativeResponseKeyphraseItem = {
  keyphrase_text: string
  normalized_keyphrase: string | null
  sentiment_label: AnalysisSentimentLabel | null
}

export type FacultyQualitativeResponseItem = {
  analysis_response_id: number
  evaluator_role: 'student' | 'department_head'
  sentiment_label: AnalysisSentimentLabel | null
  qualitative_score: number | null
  analysis_source: 'primary' | 'gemini' | 'primary_fallback'
  low_confidence: boolean
  truncated: boolean
  skipped: boolean
  skip_reason:
    | 'empty_response'
    | 'below_minimum_length'
    | 'sanitized_empty'
    | 'analysis_failed'
    | null
  keyphrases: QualitativeResponseKeyphraseItem[]
}

export type DepartmentFacultyResultItem = {
  faculty_id: number
  faculty_name: string
  overall_score: number | null
  quantitative_score_normalized: number | null
  qualitative_score: number | null
  dominant_sentiment: AnalysisSentimentLabel | null
  score_composition: AnalysisScoreComposition
  low_confidence_response_count: number
  partial_fallback: boolean
}

export type UniversityDepartmentResultItem = {
  department_id: number
  department_name: string
  overall_score: number | null
  faculty_evaluated_count: number
  faculty_total_count: number
  dominant_sentiment: AnalysisSentimentLabel | null
  score_composition: AnalysisScoreComposition | null
}

export type FacultyResultSummary = {
  overall_score: number | null
  quantitative_score_normalized: number | null
  qualitative_score: number | null
  score_composition: AnalysisScoreComposition | null
  dominant_sentiment: AnalysisSentimentLabel | null
  low_confidence_response_count: number
  partial_fallback: boolean
}

export type DepartmentResultSummary = {
  overall_score: number | null
  faculty_evaluated_count: number
  faculty_total_count: number
  dominant_sentiment: AnalysisSentimentLabel | null
  score_composition: AnalysisScoreComposition | null
}

export type UniversityResultSummary = {
  overall_score: number | null
  departments_evaluated_count: number
  departments_total_count: number
  total_faculty_evaluated: number
  dominant_sentiment: AnalysisSentimentLabel | null
  score_composition: AnalysisScoreComposition | null
}

export type FacultySummaryCollections = {
  criterion_scores: CriterionScoreItem[]
  sentiment_distribution: SentimentDistributionItem[]
  keyword_summary: KeywordSummaryItem[]
}

export type FacultyDetailCollections = {
  subject_results: FacultySubjectScoreItem[]
  qualitative_responses: FacultyQualitativeResponseItem[]
}

export type DepartmentSummaryCollections = {
  criterion_scores: CriterionScoreItem[]
  faculty_results_preview: DepartmentFacultyResultItem[]
}

export type DepartmentDetailCollections = {
  faculty_results: DepartmentFacultyResultItem[]
}

export type UniversitySummaryCollections = {
  criterion_scores: CriterionScoreItem[]
  department_results_preview: UniversityDepartmentResultItem[]
}

export type UniversityDetailCollections = {
  department_results: UniversityDepartmentResultItem[]
}

export type FacultyScopeMetadata = {
  scope: 'faculty'
  faculty_id: number
  faculty_name: string
  department_id: number | null
  department_name: string | null
}

export type DepartmentScopeMetadata = {
  scope: 'department'
  department_id: number
  department_name: string
}

export type UniversityScopeMetadata = {
  scope: 'university'
  university_id: number
}

export type AnalysisDepartmentOption = {
  department_id: number
  department_name: string
}

type AnalysisResultEnvelope<Scope, Summary, Collections> = {
  scope: Scope
  period: AnalysisResultPeriodMetadata
  evaluator_source: AnalysisResultEvaluatorSourceState
  incomplete_result_warning: AnalysisResultWarningState
  empty_state: AnalysisResultEmptyState
  summary: Summary
  collections: Collections
}

export type FacultySummaryResponse = AnalysisResultEnvelope<
  FacultyScopeMetadata,
  FacultyResultSummary,
  FacultySummaryCollections
>

export type FacultyDetailResponse = AnalysisResultEnvelope<
  FacultyScopeMetadata,
  FacultyResultSummary,
  FacultyDetailCollections
>

export type DepartmentSummaryResponse = AnalysisResultEnvelope<
  DepartmentScopeMetadata,
  DepartmentResultSummary,
  DepartmentSummaryCollections
>

export type DepartmentDetailResponse = AnalysisResultEnvelope<
  DepartmentScopeMetadata,
  DepartmentResultSummary,
  DepartmentDetailCollections
>

export type UniversitySummaryResponse = AnalysisResultEnvelope<
  UniversityScopeMetadata,
  UniversityResultSummary,
  UniversitySummaryCollections
>

export type UniversityDetailResponse = AnalysisResultEnvelope<
  UniversityScopeMetadata,
  UniversityResultSummary,
  UniversityDetailCollections
>

export type FacultyRecordItem = {
  period: AnalysisResultPeriodRecordMetadata
  student_overall_score: number | null
  department_head_overall_score: number | null
  overall_score: number | null
}

export type DepartmentRecordItem = {
  period: AnalysisResultPeriodRecordMetadata
  overall_score: number | null
}

export type UniversityRecordItem = {
  period: AnalysisResultPeriodRecordMetadata
  overall_score: number | null
}

export type FacultyRecordsResponse = {
  scope: FacultyScopeMetadata
  empty_state: AnalysisResultEmptyState
  records: FacultyRecordItem[]
}

export type DepartmentRecordsResponse = {
  scope: DepartmentScopeMetadata
  empty_state: AnalysisResultEmptyState
  records: DepartmentRecordItem[]
}

export type UniversityRecordsResponse = {
  scope: UniversityScopeMetadata
  empty_state: AnalysisResultEmptyState
  records: UniversityRecordItem[]
}

export type AnalysisDashboardSummary = {
  overall_score: number | null
  response_count: number
  previous_term_overall_score: number | null
  has_previous_term: boolean
}

export type AnalysisDashboardTrendPoint = {
  period: AnalysisResultPeriodRecordMetadata
  overall_score: number | null
  delta_from_previous_term_pp: number | null
  comparison_state: 'first_recorded' | 'hidden_previous' | 'comparable'
}

export type AnalysisDashboardComparisonItem = {
  label: string
  overall_score: number | null
  highlighted: boolean
}

export type AnalysisDashboardComparison = {
  title: string
  items: AnalysisDashboardComparisonItem[]
  is_single_member_scope: boolean
}

export type AnalysisDashboardCollections = {
  trend_points: AnalysisDashboardTrendPoint[]
  sentiment_distribution: SentimentDistributionItem[]
  criterion_scores: CriterionScoreItem[]
  strengths: CriterionScoreItem[]
  concerns: CriterionScoreItem[]
  keyword_summary: KeywordSummaryItem[]
  comparison_chart: AnalysisDashboardComparison
}

type AnalysisDashboardEnvelope<Scope> = {
  scope: Scope
  period: AnalysisResultPeriodMetadata
  incomplete_result_warning: AnalysisResultWarningState
  empty_state: AnalysisResultEmptyState
  summary: AnalysisDashboardSummary
  collections: AnalysisDashboardCollections
  available_departments: AnalysisDepartmentOption[]
  self_available: boolean | null
}

export type FacultyDashboardResponse = AnalysisDashboardEnvelope<FacultyScopeMetadata>

export type DepartmentDashboardResponse = AnalysisDashboardEnvelope<DepartmentScopeMetadata>

export type UniversityDashboardResponse = AnalysisDashboardEnvelope<UniversityScopeMetadata>

export type AnalysisRunListParams = {
  page?: number
  page_size?: number
}

export type AnalysisResultParams = {
  period_id?: number
  evaluator_source?: AnalysisResultEvaluatorSource
}

export type DepartmentDashboardParams = {
  period_id?: number
  scope?: AnalysisResultDepartmentScope
}

export type UniversityDashboardParams = {
  period_id?: number
  scope?: AnalysisResultUniversityScope
  department_id?: number
}

function buildResultParams(params: AnalysisResultParams = {}): Record<string, string> {
  const query: Record<string, string> = {}

  if (typeof params.period_id === 'number') {
    query.period_id = String(params.period_id)
  }

  if (params.evaluator_source) {
    query.evaluator_source = params.evaluator_source
  }

  return query
}

export async function listAnalysisRuns(
  params: AnalysisRunListParams = {},
): Promise<AnalysisRunPage> {
  const query: Record<string, string> = {}

  if (typeof params.page === 'number') {
    query.page = String(params.page)
  }

  if (typeof params.page_size === 'number') {
    query.page_size = String(params.page_size)
  }

  const response = await apiClient.get<AnalysisRunPage>('/api/v1/evaluations/analysis/runs', {
    params: query,
  })
  return response.data
}

export async function getAnalysisRunDetail(runId: number): Promise<AnalysisRunDetail> {
  const response = await apiClient.get<AnalysisRunDetail>(
    `/api/v1/evaluations/analysis/runs/${runId}`,
  )
  return response.data
}

export async function rerunAnalysisRun(runId: number): Promise<AnalysisRunActionResponse> {
  const response = await apiClient.post<AnalysisRunActionResponse>(
    `/api/v1/evaluations/analysis/runs/${runId}/rerun`,
  )
  return response.data
}

export async function escalateAnalysisRunToFailed(
  runId: number,
): Promise<AnalysisRunActionResponse> {
  const response = await apiClient.post<AnalysisRunActionResponse>(
    `/api/v1/evaluations/analysis/runs/${runId}/escalate-to-failed`,
  )
  return response.data
}

export async function getFacultyAnalysisSummary(
  params: AnalysisResultParams = {},
): Promise<FacultySummaryResponse> {
  const response = await apiClient.get<FacultySummaryResponse>(
    '/api/v1/evaluations/analysis/results/faculty/summary',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getFacultyAnalysisDetail(
  params: AnalysisResultParams = {},
): Promise<FacultyDetailResponse> {
  const response = await apiClient.get<FacultyDetailResponse>(
    '/api/v1/evaluations/analysis/results/faculty/detail',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getDepartmentAnalysisSummary(
  params: AnalysisResultParams = {},
): Promise<DepartmentSummaryResponse> {
  const response = await apiClient.get<DepartmentSummaryResponse>(
    '/api/v1/evaluations/analysis/results/department/summary',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getDepartmentAnalysisDetail(
  params: AnalysisResultParams = {},
): Promise<DepartmentDetailResponse> {
  const response = await apiClient.get<DepartmentDetailResponse>(
    '/api/v1/evaluations/analysis/results/department/detail',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getUniversityAnalysisSummary(
  params: AnalysisResultParams = {},
): Promise<UniversitySummaryResponse> {
  const response = await apiClient.get<UniversitySummaryResponse>(
    '/api/v1/evaluations/analysis/results/university/summary',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getUniversityAnalysisDetail(
  params: AnalysisResultParams = {},
): Promise<UniversityDetailResponse> {
  const response = await apiClient.get<UniversityDetailResponse>(
    '/api/v1/evaluations/analysis/results/university/detail',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getFacultyAnalysisRecords(): Promise<FacultyRecordsResponse> {
  const response = await apiClient.get<FacultyRecordsResponse>(
    '/api/v1/evaluations/analysis/results/faculty/records',
  )
  return response.data
}

export async function getDepartmentAnalysisRecords(): Promise<DepartmentRecordsResponse> {
  const response = await apiClient.get<DepartmentRecordsResponse>(
    '/api/v1/evaluations/analysis/results/department/records',
  )
  return response.data
}

export async function getUniversityAnalysisRecords(): Promise<UniversityRecordsResponse> {
  const response = await apiClient.get<UniversityRecordsResponse>(
    '/api/v1/evaluations/analysis/results/university/records',
  )
  return response.data
}

export async function getFacultyAnalysisDashboard(
  params: Pick<AnalysisResultParams, 'period_id'> = {},
): Promise<FacultyDashboardResponse> {
  const response = await apiClient.get<FacultyDashboardResponse>(
    '/api/v1/evaluations/analysis/results/faculty/dashboard',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getDepartmentAnalysisDashboard(
  params: DepartmentDashboardParams = {},
): Promise<DepartmentDashboardResponse> {
  const response = await apiClient.get<DepartmentDashboardResponse>(
    '/api/v1/evaluations/analysis/results/department/dashboard',
    {
      params,
    },
  )
  return response.data
}

export async function getUniversityAnalysisDashboard(
  params: UniversityDashboardParams = {},
): Promise<UniversityDashboardResponse> {
  const response = await apiClient.get<UniversityDashboardResponse>(
    '/api/v1/evaluations/analysis/results/university/dashboard',
    {
      params,
    },
  )
  return response.data
}
