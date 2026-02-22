import { apiClient } from '@/api/client'

export type EvaluatorRole = 'student' | 'department_head'
export type PeriodState = 'scheduled' | 'active' | 'ended' | 'archived'
export type AssignmentState = 'scheduled' | 'active' | 'released'
export type AssessmentPeriod = 'midterm' | 'final'

export type PeriodTemplateAssignment = {
  role: EvaluatorRole
  template_id: number | null
  template_name?: string | null
  intended_evaluator?: EvaluatorRole | null
  state: AssignmentState
  warnings?: string[]
}

export type PeriodSummarySnapshot = {
  term_label: string
  modality_label: string
  assessment_period: AssessmentPeriod
  start_at: string
  end_at: string
  assignments: PeriodTemplateAssignment[]
}

export type PeriodSummary = {
  id: number
  term_id: number
  term_label: string
  modality_id: number
  modality_label: string
  assessment_period: AssessmentPeriod
  state: PeriodState
  start_at: string
  end_at: string
  template_assignments: PeriodTemplateAssignment[]
  summary_snapshot?: PeriodSummarySnapshot | null
}

export type PeriodRead = PeriodSummary & {
  evaluator_counts?: {
    students: number
    department_heads: number
  } | null
  usage_metrics?: {
    pending_tasks: number
    submitted: number
  } | null
}

export type PeriodListResponse = {
  data: PeriodSummary[]
  pagination: {
    page: number
    page_size: number
    total_items: number
    total_pages: number
  }
}

export type TemplateAssignmentInput = {
  role: EvaluatorRole
  template_id: number
  force_mismatch?: boolean
}

export type PeriodCreatePayload = {
  term_id: number
  modality_id: number
  assessment_period: AssessmentPeriod
  start_at: string
  end_at: string
  template_assignments: TemplateAssignmentInput[]
  allow_cross_role_templates?: boolean
}

export type PeriodPatchPayload = {
  term_id?: number
  modality_id?: number
  start_at?: string
  end_at?: string
  template_assignments?: TemplateAssignmentInput[]
  unassign_templates?: EvaluatorRole[]
}

export type TemplateUsage = {
  template_id: number
  active_count: number
  scheduled_count: number
  periods: Array<{
    period_id: number
    term_label: string
    modality_label: string
    modality_id: number
    assessment_period: AssessmentPeriod
    state: PeriodState
    evaluator_role: EvaluatorRole
    start_at: string
    end_at: string
  }>
}

export type PeriodWindowMeta = {
  min_window_days: number
  max_window_days: number
  max_start_lead_days: number
}

export async function listEvaluationPeriods(params?: {
  state?: PeriodState | 'all'
  page?: number
  page_size?: number
}): Promise<PeriodListResponse> {
  const query: Record<string, string> = {}
  if (params?.state && params.state !== 'all') {
    query.state = params.state
  }
  if (typeof params?.page === 'number') {
    query.page = String(params.page)
  }
  if (typeof params?.page_size === 'number') {
    query.page_size = String(params.page_size)
  }
  const response = await apiClient.get<PeriodListResponse>('/api/v1/evaluations/periods', {
    params: query,
  })
  return response.data
}

export async function createEvaluationPeriod(payload: PeriodCreatePayload): Promise<PeriodRead> {
  const response = await apiClient.post<PeriodRead>('/api/v1/evaluations/periods', payload)
  return response.data
}

export async function updateEvaluationPeriod(
  periodId: number,
  payload: PeriodPatchPayload,
): Promise<PeriodRead> {
  const response = await apiClient.patch<PeriodRead>(
    `/api/v1/evaluations/periods/${periodId}`,
    payload,
  )
  return response.data
}

export async function cancelEvaluationPeriod(periodId: number): Promise<void> {
  await apiClient.delete(`/api/v1/evaluations/periods/${periodId}`)
}

export async function fetchTemplateUsage(templateId: number): Promise<TemplateUsage> {
  const response = await apiClient.get<TemplateUsage>(
    `/api/v1/evaluations/templates/${templateId}/usage`,
  )
  return response.data
}

export async function fetchEvaluationPeriodMeta(): Promise<PeriodWindowMeta> {
  const response = await apiClient.get<PeriodWindowMeta>('/api/v1/evaluations/periods/meta')
  return response.data
}
