import axios, { type AxiosError } from 'axios'

import { apiClient } from '@/api/client'
import type { LikertScale } from '@/api/evaluations/templates'

export type EvaluationExecutionRole = 'student' | 'department_head'
export type EvaluationTaskStatus = 'pending' | 'started' | 'submitted'
export type EvaluationAssessmentPeriod = 'midterm' | 'final'
export type EvaluationQuestionType = 'likert' | 'open_ended'
export type EvaluationPeriodState = 'scheduled' | 'active' | 'ended' | 'archived'
export type EvaluationTemplateMode = 'shared' | 'separate'

export type EvaluationExecutionApiError = {
  status: number
  code?: string | null
  message?: string | null
  requestId?: string
}

type ErrorEnvelope = {
  error?: {
    code?: string | null
    message?: string | null
  } | null
  requestId?: string | null
}

export type EvaluationFacultyContext = {
  id: number
  display_name: string
  department_id?: number | null
  department_name?: string | null
}

export type EvaluationSubjectContext = {
  id: number
  subject_name_abbreviated: string
  subject_full_name?: string | null
}

export type EvaluationSubjectOfferingContext = {
  id: number
  edp_code?: string | null
  subject_type?: string | null
  start_time?: string | null
  end_time?: string | null
  days?: string | null
  room?: string | null
}

export type EvaluationPeriodContext = {
  id: number
  term_id: number
  semester: string
  school_year_label?: string | null
  modality_id: number
  modality_label?: string | null
  assessment_period: EvaluationAssessmentPeriod
  start_at: string
  end_at: string
  due_at: string
}

export type EvaluationQuestionSnapshot = {
  id: number
  criterion_id?: number | null
  criterion_title?: string | null
  type: EvaluationQuestionType
  prompt: string
  placeholder?: string | null
  is_required: boolean
  order_index: number
}

export type EvaluationTemplateSnapshot = {
  template_id: number
  template_version_id: number
  template_name: string
  intended_evaluator: string
  likert_scale: LikertScale
  questions: EvaluationQuestionSnapshot[]
}

export type EvaluationDraftResponseInput = {
  question_id: number
  likert_value?: number | null
  text_value?: string | null
}

export type EvaluationDraftState = {
  task_id: number
  responses: EvaluationDraftResponseInput[]
  progress_pct: number
  started_at?: string | null
  draft_saved_at: string
}

export type EvaluationPendingListItem = {
  evaluation_id: number
  role: EvaluationExecutionRole
  status: EvaluationTaskStatus
  faculty: EvaluationFacultyContext
  period: EvaluationPeriodContext
  subject?: EvaluationSubjectContext | null
  subject_offering?: EvaluationSubjectOfferingContext | null
  progress_pct: number
  draft_saved_at?: string | null
}

export type EvaluationPagination = {
  page: number
  page_size: number
  total_items: number
  total_pages: number
}

export type EvaluationPendingListResult = {
  pagination: EvaluationPagination
  items: EvaluationPendingListItem[]
}

export type EvaluationOverviewPeriod = {
  period_id: number
  school_year_label?: string | null
  semester: string
  assessment_period: EvaluationAssessmentPeriod
  modality_label?: string | null
  template_mode: EvaluationTemplateMode
  start_at: string
  end_at: string
  state: EvaluationPeriodState
}

export type EvaluationExecutionOverviewResult = {
  role: EvaluationExecutionRole
  active_periods: EvaluationOverviewPeriod[]
  recently_ended_period?: EvaluationOverviewPeriod | null
  upcoming_periods: EvaluationOverviewPeriod[]
}

export type EvaluationPendingDetail = EvaluationPendingListItem & {
  template: EvaluationTemplateSnapshot
  draft?: EvaluationDraftState | null
  can_submit: boolean
}

export type EvaluationDraftUpsertRequest = {
  started_at?: string | null
  responses: EvaluationDraftResponseInput[]
  progress_pct?: number
}

export type EvaluationDraftDiscardResult = {
  task_id: number
  discarded: boolean
}

export type EvaluationSubmitRequest = {
  started_at?: string | null
  responses: EvaluationDraftResponseInput[]
  acknowledged_warning_codes?: string[] | null
}

export type SubmissionFlagCode =
  | 'TOO_FAST_COMPLETION'
  | 'STRAIGHT_LINING_DETECTED'
  | 'SUSPICIOUS_RESPONSE_DETECTED'

export type EvaluationRuleCode =
  | 'too_fast_completion'
  | 'straight_lining'
  | 'gibberish'
  | 'profanity'
  | 'symbols_only'
  | 'low_information'
  | 'exact_duplicate'
  | 'high_similarity'
  | 'repeated_pattern'

export type EvaluationQuestionIssueCode =
  | 'meaningful_feedback_required'
  | 'invalid_text_detected'
  | 'avoid_symbols_only'
  | 'inappropriate_language_warning'
  | 'generic_response_warning'

export type EvaluationQuestionIssue = {
  code: EvaluationQuestionIssueCode
  message: string
  severity: 'warn' | 'block'
  rule_code: EvaluationRuleCode
}

export type EvaluationTriggeredRule = {
  code: EvaluationRuleCode
  scope: 'submission' | 'response'
  action: 'warn' | 'block' | 'log'
  score: number
  override: boolean
  question_id?: number | null
  message: string
  acknowledgement_code?: string | null
  metadata: Record<string, unknown>
}

export type EvaluationValidationSummary = {
  version: 2
  outcome: 'allow' | 'warn' | 'block'
  total_score: number
  submission_flags: SubmissionFlagCode[]
  triggered_rules: EvaluationTriggeredRule[]
  question_issues: Record<number, EvaluationQuestionIssue[]>
  validated_at: string
}

export type EvaluationSubmitResult =
  | {
      outcome: 'submitted'
      submission_id: number
      evaluation_id: number
      submitted_at: string
      status: 'submitted'
      validation: EvaluationValidationSummary
    }
  | {
      outcome: 'warn'
      evaluation_id: number
      confirmation_required: true
      validation: EvaluationValidationSummary
    }
  | {
      outcome: 'block'
      evaluation_id: number
      confirmation_required: false
      validation: EvaluationValidationSummary
    }

export type EvaluationSubmissionItemRead = {
  question_id?: number | null
  question_prompt: string
  criterion_title?: string | null
  response_type: EvaluationQuestionType
  likert_value?: number | null
  text_value?: string | null
}

export type EvaluationHistoryListItem = {
  submission_id: number
  evaluation_id: number
  role: EvaluationExecutionRole
  faculty: EvaluationFacultyContext
  period: EvaluationPeriodContext
  subject?: EvaluationSubjectContext | null
  subject_offering?: EvaluationSubjectOfferingContext | null
  submitted_at: string
}

export type EvaluationHistoryListResult = {
  pagination: EvaluationPagination
  filters: {
    school_year_labels: string[]
    semesters: string[]
    assessment_periods: Array<'midterm' | 'final'>
  }
  items: EvaluationHistoryListItem[]
}

export type EvaluationHistoryDetail = EvaluationHistoryListItem & {
  template: EvaluationTemplateSnapshot
  items_detail: EvaluationSubmissionItemRead[]
}

function toExecutionApiError(error: unknown): EvaluationExecutionApiError {
  if (axios.isAxiosError(error)) {
    const requestId = (error as AxiosError & { requestId?: string }).requestId
    if (!error.response) {
      return {
        status: 0,
        code: null,
        message: null,
        requestId,
      }
    }

    const responsePayload = error.response.data as ErrorEnvelope | undefined
    return {
      status: error.response.status,
      code: responsePayload?.error?.code ?? null,
      message: responsePayload?.error?.message ?? null,
      requestId: responsePayload?.requestId ?? requestId,
    }
  }

  throw error
}

export async function listExecutionPending(params: {
  role: EvaluationExecutionRole
  page?: number
  page_size?: number
  q?: string
}): Promise<EvaluationPendingListResult> {
  try {
    const response = await apiClient.get<EvaluationPendingListResult>(
      '/api/v1/me/evaluations/pending',
      {
        params,
      },
    )
    return response.data
  } catch (error) {
    throw toExecutionApiError(error)
  }
}

export async function getExecutionOverview(params: {
  role: EvaluationExecutionRole
}): Promise<EvaluationExecutionOverviewResult> {
  try {
    const response = await apiClient.get<EvaluationExecutionOverviewResult>(
      '/api/v1/me/evaluations/overview',
      {
        params,
      },
    )
    return response.data
  } catch (error) {
    throw toExecutionApiError(error)
  }
}

export async function getExecutionPendingDetail(
  evaluationId: number,
): Promise<EvaluationPendingDetail> {
  try {
    const response = await apiClient.get<EvaluationPendingDetail>(
      `/api/v1/me/evaluations/pending/${evaluationId}`,
    )
    return response.data
  } catch (error) {
    throw toExecutionApiError(error)
  }
}

export async function saveExecutionDraft(
  evaluationId: number,
  payload: EvaluationDraftUpsertRequest,
): Promise<EvaluationDraftState> {
  try {
    const response = await apiClient.put<EvaluationDraftState>(
      `/api/v1/me/evaluations/pending/${evaluationId}/draft`,
      payload,
    )
    return response.data
  } catch (error) {
    throw toExecutionApiError(error)
  }
}

export async function discardExecutionDraft(
  evaluationId: number,
): Promise<EvaluationDraftDiscardResult> {
  try {
    const response = await apiClient.delete<EvaluationDraftDiscardResult>(
      `/api/v1/me/evaluations/pending/${evaluationId}/draft`,
    )
    return response.data
  } catch (error) {
    throw toExecutionApiError(error)
  }
}

export async function submitExecutionEvaluation(
  evaluationId: number,
  payload: EvaluationSubmitRequest,
): Promise<EvaluationSubmitResult> {
  try {
    const response = await apiClient.post<EvaluationSubmitResult>(
      `/api/v1/me/evaluations/pending/${evaluationId}/submission`,
      payload,
    )
    return response.data
  } catch (error) {
    throw toExecutionApiError(error)
  }
}

export async function listExecutionHistory(params: {
  role: EvaluationExecutionRole
  page?: number
  page_size?: number
  q?: string
  school_year_label?: string
  semester?: string
  assessment_period?: 'midterm' | 'final'
}): Promise<EvaluationHistoryListResult> {
  try {
    const response = await apiClient.get<EvaluationHistoryListResult>(
      '/api/v1/me/evaluations/history',
      {
        params,
      },
    )
    return response.data
  } catch (error) {
    throw toExecutionApiError(error)
  }
}

export async function getExecutionHistoryDetail(
  submissionId: number,
): Promise<EvaluationHistoryDetail> {
  try {
    const response = await apiClient.get<EvaluationHistoryDetail>(
      `/api/v1/me/evaluations/history/${submissionId}`,
    )
    return response.data
  } catch (error) {
    throw toExecutionApiError(error)
  }
}
