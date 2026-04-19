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
export type AnalysisResultSelectionKind = 'single_run' | 'rollup'
export type AnalysisResultRollupNoticeCode = 'completed_only' | 'detail_unavailable'
export type AnalysisResultDepartmentScope = 'department' | 'self'
export type AnalysisResultUniversityScope = 'university' | 'department'

export type AnalysisRunListItem = {
  id: number
  timeframe_id?: number
  period_id: number | null
  source_kind?: 'live_period' | 'historical_archive'
  archive_id?: number | null
  period_label: string
  school_year_label: string
  semester: string
  assessment_period: string | null
  status: AnalysisRunStatus
  triggered_at: string
  completed_at: string | null
  form_config_type: 'shared' | 'separate' | null
  score_composition: AnalysisScoreComposition | null
  submission_count: number
  qualitative_response_count: number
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
  filters: {
    school_year_labels: string[]
    semesters: string[]
  }
}

export type AnalysisRunBatchSummary = {
  total: number
  pending: number
  in_progress: number
  completed: number
  skipped: number
  failed: number
}

export type AnalysisRunIssue = {
  severity: 'low' | 'medium' | 'high' | string
  title: string
  summary: string
  recommended_action: string
  affected_batch?: number | null
  technical_code?: string | null
  technical_details?: Record<string, unknown> | null
}

export type AnalysisRunDetail = AnalysisRunListItem & {
  no_responses: boolean
  has_incomplete_results_warning: boolean
  batch_summary: AnalysisRunBatchSummary
  error_count: number
  error_summary: Array<Record<string, unknown>>
  issues: AnalysisRunIssue[]
}

export type AnalysisRunActionResponse = {
  run: AnalysisRunDetail
}

export type AnalysisResultPeriodMetadata = {
  timeframe_id?: number | null
  period_id: number | null
  run_id: number | null
  period_label: string | null
  school_year_label: string | null
  semester: string | null
  assessment_period: string | null
  run_status: AnalysisRunStatus | null
  source_kind: 'live_period' | 'historical_archive' | null
  selection_kind: AnalysisResultSelectionKind
  matched_run_count: number
  detail_available: boolean
  rollup_notice_code: AnalysisResultRollupNoticeCode | null
  rollup_notice_message: string | null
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
  analysis_source: 'primary'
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

export type AnalysisSubjectOption = {
  subject_id: number
  subject_code: string | null
  subject_name: string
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

export type AnalysisRecordPagination = {
  page: number
  page_size: number
  total_items: number
  total_pages: number
}

export type AnalysisRecordFilterOptions = {
  school_year_labels: string[]
  semesters: string[]
  assessment_periods: Array<'midterm' | 'final'>
}

export type FacultyRecordsResponse = {
  scope: FacultyScopeMetadata
  empty_state: AnalysisResultEmptyState
  filters: AnalysisRecordFilterOptions
  pagination: AnalysisRecordPagination
  records: FacultyRecordItem[]
}

export type DepartmentRecordsResponse = {
  scope: DepartmentScopeMetadata
  empty_state: AnalysisResultEmptyState
  filters: AnalysisRecordFilterOptions
  pagination: AnalysisRecordPagination
  records: DepartmentRecordItem[]
}

export type UniversityRecordsResponse = {
  scope: UniversityScopeMetadata
  empty_state: AnalysisResultEmptyState
  filters: AnalysisRecordFilterOptions
  pagination: AnalysisRecordPagination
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

export type AnalysisTextResponseItem = {
  analysis_response_id: number
  template_question_id: number | null
  prompt: string | null
  evaluator_role: 'student' | 'department_head'
  authored_by_current_user: boolean
  text: string
  sentiment_label: AnalysisSentimentLabel | null
  qualitative_score: number | null
  analysis_source: 'primary'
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

export type AnalysisFeedbackBuckets = {
  positive: AnalysisTextResponseItem[]
  neutral: AnalysisTextResponseItem[]
  negative: AnalysisTextResponseItem[]
}

export type AnalysisOverviewCriteriaSection = {
  label: string
  evaluator_source: AnalysisResultEvaluatorSource
  criteria: CriterionScoreItem[]
}

export type AnalysisOverviewCriteriaBreakdown = {
  template_mode: 'shared' | 'separate' | null
  combined_sections: AnalysisOverviewCriteriaSection[]
  student_sections: AnalysisOverviewCriteriaSection[]
  department_head_sections: AnalysisOverviewCriteriaSection[]
}

export type AnalysisOverviewSummary = {
  academic_term_label: string | null
  respondents_count: number
  overall_score: number | null
}

export type AnalysisOverviewCollections = {
  comparison_chart: AnalysisDashboardComparison
  criteria_breakdown: AnalysisOverviewCriteriaBreakdown
  student_feedback: AnalysisFeedbackBuckets
  department_head_remarks: AnalysisTextResponseItem[]
  feedback: AnalysisFeedbackBuckets
}

type AnalysisOverviewEnvelope<Scope> = {
  scope: Scope
  period: AnalysisResultPeriodMetadata
  incomplete_result_warning: AnalysisResultWarningState
  empty_state: AnalysisResultEmptyState
  summary: AnalysisOverviewSummary
  collections: AnalysisOverviewCollections
  available_departments: AnalysisDepartmentOption[]
  self_available: boolean | null
}

export type FacultyOverviewResponse = AnalysisOverviewEnvelope<FacultyScopeMetadata>

export type DepartmentOverviewResponse = AnalysisOverviewEnvelope<DepartmentScopeMetadata>

export type UniversityOverviewResponse = AnalysisOverviewEnvelope<UniversityScopeMetadata>

export type AnalysisTemplateQuestionMetric = {
  template_question_id: number | null
  prompt: string
  question_type: string
  average_score: number | null
  response_count: number
}

export type AnalysisTemplateOpenEndedQuestion = {
  template_question_id: number | null
  prompt: string
  average_qualitative_score: number | null
  response_count: number
  sentiment_counts: AnalysisSentimentCountSummary
  responses?: AnalysisTextResponseItem[]
}

export type AnalysisSentimentCountSummary = {
  positive: number
  neutral: number
  negative: number
}

export type AnalysisOpenEndedResponseItem = AnalysisTextResponseItem & {
  section_label: string
}

export type AnalysisOpenEndedResponsesPage = {
  items: AnalysisOpenEndedResponseItem[]
  pagination: AnalysisRecordPagination
}

export type AnalysisTemplateCriterionMetric = {
  criterion_id: number
  title: string
  description: string | null
  weight_pct?: number | null
  average_score: number | null
  questions: AnalysisTemplateQuestionMetric[]
}

export type AnalysisResultContextLabel = 'overall' | 'selected_subject'

export type AnalysisTemplateDetailSection = {
  label: string
  evaluator_source: AnalysisResultEvaluatorSource
  template_id: number | null
  template_name: string | null
  scale_max: number | null
  context_label: AnalysisResultContextLabel
  criteria: AnalysisTemplateCriterionMetric[]
  open_ended_questions: AnalysisTemplateOpenEndedQuestion[]
}

export type AnalysisTemplateDetailSummary = {
  template_mode: 'shared' | 'separate' | null
  respondents_count: number
  numerical_weight: number
  qualitative_weight: number
  overall_numerical_score: number | null
  overall_numerical_score_context: AnalysisResultContextLabel
  qualitative_score: number | null
  qualitative_score_context: AnalysisResultContextLabel
  dominant_sentiment: AnalysisSentimentLabel | null
  sentiment_distribution: SentimentDistributionItem[]
  overall_evaluation_score: number | null
  overall_evaluation_score_context: AnalysisResultContextLabel
}

export type AnalysisTemplateDetailCollections = {
  sections: AnalysisTemplateDetailSection[]
}

type AnalysisTemplateDetailEnvelope<Scope> = {
  scope: Scope
  period: AnalysisResultPeriodMetadata
  evaluator_source: AnalysisResultEvaluatorSourceState
  incomplete_result_warning: AnalysisResultWarningState
  empty_state: AnalysisResultEmptyState
  summary: AnalysisTemplateDetailSummary
  collections: AnalysisTemplateDetailCollections
  available_departments: AnalysisDepartmentOption[]
  self_available: boolean | null
  subject_options: AnalysisSubjectOption[]
  selected_subject_id: number | null
}

export type FacultyTemplateDetailResponse = AnalysisTemplateDetailEnvelope<FacultyScopeMetadata>

export type DepartmentTemplateDetailResponse =
  AnalysisTemplateDetailEnvelope<DepartmentScopeMetadata>

export type UniversityTemplateDetailResponse =
  AnalysisTemplateDetailEnvelope<UniversityScopeMetadata>

export type AnalysisRunListParams = {
  page?: number
  page_size?: number
  search?: string
  school_year_label?: string
  semester?: string
  assessment_period?: string
  status?: AnalysisRunStatus
}

export type AnalysisResultParams = {
  timeframe_id?: number
  period_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  evaluator_source?: AnalysisResultEvaluatorSource
}

export type AnalysisRecordListParams = {
  page?: number
  page_size?: number
  search?: string
  school_year_label?: string
  semester?: string
  assessment_period?: 'midterm' | 'final'
}

export type FacultyOverviewParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
}

export type DepartmentOverviewParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  scope?: AnalysisResultDepartmentScope
}

export type UniversityOverviewParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  scope?: AnalysisResultUniversityScope
  department_id?: number
}

export type FacultyTemplateDetailParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  evaluator_source?: AnalysisResultEvaluatorSource
  subject_id?: number
}

export type DepartmentTemplateDetailParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  scope?: AnalysisResultDepartmentScope
  evaluator_source?: AnalysisResultEvaluatorSource
  subject_id?: number
}

export type UniversityTemplateDetailParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  scope?: AnalysisResultUniversityScope
  department_id?: number
  evaluator_source?: AnalysisResultEvaluatorSource
}

export type FacultyOpenEndedResponsesParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  evaluator_source?: AnalysisResultEvaluatorSource
  subject_id?: number
  template_question_id?: number
  sentiment?: AnalysisSentimentLabel
  page?: number
  page_size?: number
}

export type DepartmentOpenEndedResponsesParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  scope?: AnalysisResultDepartmentScope
  evaluator_source?: AnalysisResultEvaluatorSource
  subject_id?: number
  template_question_id?: number
  sentiment?: AnalysisSentimentLabel
  page?: number
  page_size?: number
}

export type UniversityOpenEndedResponsesParams = {
  timeframe_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  scope?: AnalysisResultUniversityScope
  department_id?: number
  evaluator_source?: AnalysisResultEvaluatorSource
  template_question_id?: number
  sentiment?: AnalysisSentimentLabel
  page?: number
  page_size?: number
}

export type DepartmentDashboardParams = {
  period_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  scope?: AnalysisResultDepartmentScope
}

export type UniversityDashboardParams = {
  period_id?: number
  source_kind?: 'live_period' | 'historical_archive'
  school_year_label?: string
  semester?: string
  assessment_period?: string
  scope?: AnalysisResultUniversityScope
  department_id?: number
}

function withExtraParams(
  params: AnalysisResultParams,
  extra: Record<string, string | undefined>,
): Record<string, string> {
  const query = buildResultParams(params)
  for (const [key, value] of Object.entries(extra)) {
    if (typeof value === 'string' && value.length > 0) {
      query[key] = value
    }
  }
  return query
}

function buildResultParams(params: AnalysisResultParams = {}): Record<string, string> {
  const query: Record<string, string> = {}

  if (typeof params.timeframe_id === 'number') {
    query.timeframe_id = String(params.timeframe_id)
  }

  if (typeof params.period_id === 'number') {
    query.period_id = String(params.period_id)
  }

  if (params.source_kind) {
    query.source_kind = params.source_kind
  }

  if (params.school_year_label) {
    query.school_year_label = params.school_year_label
  }

  if (params.semester) {
    query.semester = params.semester
  }

  if (params.assessment_period) {
    query.assessment_period = params.assessment_period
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

  if (params.search) {
    query.search = params.search
  }

  if (params.school_year_label) {
    query.school_year_label = params.school_year_label
  }

  if (params.semester) {
    query.semester = params.semester
  }

  if (params.assessment_period) {
    query.assessment_period = params.assessment_period
  }

  if (params.status) {
    query.status = params.status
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

export async function getFacultyAnalysisRecords(
  params: AnalysisRecordListParams = {},
): Promise<FacultyRecordsResponse> {
  const response = await apiClient.get<FacultyRecordsResponse>(
    '/api/v1/evaluations/analysis/results/faculty/records',
    { params },
  )
  return response.data
}

export async function getDepartmentAnalysisRecords(
  params: AnalysisRecordListParams = {},
): Promise<DepartmentRecordsResponse> {
  const response = await apiClient.get<DepartmentRecordsResponse>(
    '/api/v1/evaluations/analysis/results/department/records',
    { params },
  )
  return response.data
}

export async function getUniversityAnalysisRecords(
  params: AnalysisRecordListParams = {},
): Promise<UniversityRecordsResponse> {
  const response = await apiClient.get<UniversityRecordsResponse>(
    '/api/v1/evaluations/analysis/results/university/records',
    { params },
  )
  return response.data
}

export async function getFacultyAnalysisDashboard(
  params: Pick<
    AnalysisResultParams,
    'period_id' | 'source_kind' | 'school_year_label' | 'semester' | 'assessment_period'
  > = {},
): Promise<FacultyDashboardResponse> {
  const response = await apiClient.get<FacultyDashboardResponse>(
    '/api/v1/evaluations/analysis/results/faculty/dashboard',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getFacultyAnalysisOverview(
  params: FacultyOverviewParams,
): Promise<FacultyOverviewResponse> {
  const response = await apiClient.get<FacultyOverviewResponse>(
    '/api/v1/evaluations/analysis/results/faculty/overview',
    {
      params: buildResultParams(params),
    },
  )
  return response.data
}

export async function getDepartmentAnalysisOverview(
  params: DepartmentOverviewParams,
): Promise<DepartmentOverviewResponse> {
  const response = await apiClient.get<DepartmentOverviewResponse>(
    '/api/v1/evaluations/analysis/results/department/overview',
    {
      params: withExtraParams(params, {
        scope: params.scope,
      }),
    },
  )
  return response.data
}

export async function getUniversityAnalysisOverview(
  params: UniversityOverviewParams,
): Promise<UniversityOverviewResponse> {
  const response = await apiClient.get<UniversityOverviewResponse>(
    '/api/v1/evaluations/analysis/results/university/overview',
    {
      params: withExtraParams(params, {
        scope: params.scope,
        department_id:
          typeof params.department_id === 'number' ? String(params.department_id) : undefined,
      }),
    },
  )
  return response.data
}

export async function getFacultyAnalysisTemplateDetail(
  params: FacultyTemplateDetailParams,
): Promise<FacultyTemplateDetailResponse> {
  const response = await apiClient.get<FacultyTemplateDetailResponse>(
    '/api/v1/evaluations/analysis/results/faculty/template-detail',
    {
      params: withExtraParams(params, {
        evaluator_source: params.evaluator_source,
        subject_id: typeof params.subject_id === 'number' ? String(params.subject_id) : undefined,
      }),
    },
  )
  return response.data
}

export async function getFacultyAnalysisOpenEndedResponses(
  params: FacultyOpenEndedResponsesParams,
): Promise<AnalysisOpenEndedResponsesPage> {
  const response = await apiClient.get<AnalysisOpenEndedResponsesPage>(
    '/api/v1/evaluations/analysis/results/faculty/open-ended-responses',
    {
      params: withExtraParams(params, {
        evaluator_source: params.evaluator_source,
        subject_id: typeof params.subject_id === 'number' ? String(params.subject_id) : undefined,
        template_question_id:
          typeof params.template_question_id === 'number'
            ? String(params.template_question_id)
            : undefined,
        sentiment: params.sentiment,
        page: typeof params.page === 'number' ? String(params.page) : undefined,
        page_size: typeof params.page_size === 'number' ? String(params.page_size) : undefined,
      }),
    },
  )
  return response.data
}

export async function getDepartmentAnalysisTemplateDetail(
  params: DepartmentTemplateDetailParams,
): Promise<DepartmentTemplateDetailResponse> {
  const response = await apiClient.get<DepartmentTemplateDetailResponse>(
    '/api/v1/evaluations/analysis/results/department/template-detail',
    {
      params: withExtraParams(params, {
        scope: params.scope,
        evaluator_source: params.evaluator_source,
        subject_id: typeof params.subject_id === 'number' ? String(params.subject_id) : undefined,
      }),
    },
  )
  return response.data
}

export async function getDepartmentAnalysisOpenEndedResponses(
  params: DepartmentOpenEndedResponsesParams,
): Promise<AnalysisOpenEndedResponsesPage> {
  const response = await apiClient.get<AnalysisOpenEndedResponsesPage>(
    '/api/v1/evaluations/analysis/results/department/open-ended-responses',
    {
      params: withExtraParams(params, {
        scope: params.scope,
        evaluator_source: params.evaluator_source,
        subject_id: typeof params.subject_id === 'number' ? String(params.subject_id) : undefined,
        template_question_id:
          typeof params.template_question_id === 'number'
            ? String(params.template_question_id)
            : undefined,
        sentiment: params.sentiment,
        page: typeof params.page === 'number' ? String(params.page) : undefined,
        page_size: typeof params.page_size === 'number' ? String(params.page_size) : undefined,
      }),
    },
  )
  return response.data
}

export async function getUniversityAnalysisTemplateDetail(
  params: UniversityTemplateDetailParams,
): Promise<UniversityTemplateDetailResponse> {
  const response = await apiClient.get<UniversityTemplateDetailResponse>(
    '/api/v1/evaluations/analysis/results/university/template-detail',
    {
      params: withExtraParams(params, {
        scope: params.scope,
        department_id:
          typeof params.department_id === 'number' ? String(params.department_id) : undefined,
        evaluator_source: params.evaluator_source,
      }),
    },
  )
  return response.data
}

export async function getUniversityAnalysisOpenEndedResponses(
  params: UniversityOpenEndedResponsesParams,
): Promise<AnalysisOpenEndedResponsesPage> {
  const response = await apiClient.get<AnalysisOpenEndedResponsesPage>(
    '/api/v1/evaluations/analysis/results/university/open-ended-responses',
    {
      params: withExtraParams(params, {
        scope: params.scope,
        department_id:
          typeof params.department_id === 'number' ? String(params.department_id) : undefined,
        evaluator_source: params.evaluator_source,
        template_question_id:
          typeof params.template_question_id === 'number'
            ? String(params.template_question_id)
            : undefined,
        sentiment: params.sentiment,
        page: typeof params.page === 'number' ? String(params.page) : undefined,
        page_size: typeof params.page_size === 'number' ? String(params.page_size) : undefined,
      }),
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
      params: withExtraParams(params, {
        scope: params.scope,
      }),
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
      params: withExtraParams(params, {
        scope: params.scope,
        department_id:
          typeof params.department_id === 'number' ? String(params.department_id) : undefined,
      }),
    },
  )
  return response.data
}
