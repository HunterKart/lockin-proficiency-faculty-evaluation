import { apiClient } from '@/api/client'

export type EvaluationPeriodTemplateAssignment = {
  role: string
  template_id: number
  template_name?: string | null
  intended_evaluator?: string | null
  state: string
  warnings?: string[]
}

export type EvaluationPeriodTemplateSummary = {
  template_id: number
  template_name: string
  intended_evaluator: 'student' | 'department_head' | 'shared'
  template_version_id: number
  template_version_number: number
}

export type EvaluationPeriodTemplateSetup =
  | {
      mode: 'shared'
      shared_template: EvaluationPeriodTemplateSummary
    }
  | {
      mode: 'separate'
      student_template: EvaluationPeriodTemplateSummary
      department_head_template: EvaluationPeriodTemplateSummary
    }

export type EvaluationPeriodSummarySnapshot = {
  school_year_label?: string
  semester?: string
  term_label: string
  modality_label: string
  assessment_period: 'midterm' | 'final'
  start_at: string
  end_at: string
  notification_enabled?: boolean
  template_setup?: EvaluationPeriodTemplateSetup
  assignments: EvaluationPeriodTemplateAssignment[]
}

export type EvaluationPeriodSummary = {
  id: number
  school_year_id: number
  school_year_label: string
  term_id: number
  semester: string
  term_label: string
  modality_id: number
  modality_label: string
  assessment_period: 'midterm' | 'final'
  state: 'scheduled' | 'active' | 'ended' | 'archived'
  notification_enabled: boolean
  version: number
  start_at: string
  end_at: string
  template_setup: EvaluationPeriodTemplateSetup
  template_assignments: EvaluationPeriodTemplateAssignment[]
  summary_snapshot?: EvaluationPeriodSummarySnapshot | null
}

export type EvaluationPeriodListResponse = {
  data: EvaluationPeriodSummary[]
  pagination: {
    page: number
    page_size: number
    total_items: number
    total_pages: number
  }
}

export type EvaluationPeriodMeta = {
  min_window_days: number
  max_window_days: number
  max_start_lead_days: number
  allowed_assessment_periods: Array<'midterm' | 'final'>
  default_notification_enabled: boolean
}

export type EvaluationTemplateUsage = {
  template_id: number
  active_count: number
  scheduled_count: number
  periods: Array<{
    period_id: number
    term_label: string
    modality_label: string
    modality_id: number
    assessment_period: string
    state: string
    evaluator_role: string
    start_at: string
    end_at: string
  }>
}

export type ListEvaluationPeriodsParams = {
  state?: 'scheduled' | 'active' | 'ended' | 'archived' | 'all'
  role?: 'student' | 'department_head' | 'all'
  school_year_id?: number
  term_id?: number
  q?: string
  page?: number
  page_size?: number
}

export async function getEvaluationPeriodMeta(): Promise<EvaluationPeriodMeta> {
  const response = await apiClient.get<EvaluationPeriodMeta>('/api/v1/evaluations/periods/meta')
  return response.data
}

export async function listEvaluationPeriods(
  params: ListEvaluationPeriodsParams = {},
): Promise<EvaluationPeriodListResponse> {
  const query: Record<string, string> = {}
  if (params.state && params.state !== 'all') {
    query.state = params.state
  }
  if (params.role && params.role !== 'all') {
    query.role = params.role
  }
  if (typeof params.school_year_id === 'number') {
    query.school_year_id = String(params.school_year_id)
  }
  if (typeof params.term_id === 'number') {
    query.term_id = String(params.term_id)
  }
  if (params.q) {
    query.q = params.q
  }
  if (typeof params.page === 'number') {
    query.page = String(params.page)
  }
  if (typeof params.page_size === 'number') {
    query.page_size = String(params.page_size)
  }

  const response = await apiClient.get<EvaluationPeriodListResponse>(
    '/api/v1/evaluations/periods',
    {
      params: query,
    },
  )
  return response.data
}

export async function getTemplateUsage(templateId: number): Promise<EvaluationTemplateUsage> {
  const response = await apiClient.get<EvaluationTemplateUsage>(
    `/api/v1/evaluations/templates/${templateId}/usage`,
  )
  return response.data
}
