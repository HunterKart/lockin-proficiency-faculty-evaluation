import { apiClient } from '@/api/client'

export type TemplateStatus = 'draft' | 'active' | 'assigned' | 'archived'
export type LikertScale = '4_point' | '5_point' | '7_point'
export type IntendedEvaluator = 'student' | 'department_head' | 'shared'

export type TemplateCriterion = {
  id: number
  order_index: number
  title: string
  description?: string | null
  weight_pct: number
}

export type TemplateQuestion = {
  id: number
  criterion_id: number | null
  type: 'likert' | 'open_ended'
  prompt: string
  placeholder?: string | null
  is_required: boolean
  order_index: number
}

export type TemplateAssignedCounts = {
  active: number
  scheduled: number
}

export type TemplateSummary = {
  id: number
  code: string
  name: string
  intended_evaluator: IntendedEvaluator
  status: TemplateStatus
  likert_scale: LikertScale
  version: number
  created_at: string
  updated_at: string
  assigned_counts?: TemplateAssignedCounts | null
}

export type TemplateDetail = TemplateSummary & {
  criteria: TemplateCriterion[]
  questions: TemplateQuestion[]
  activation_ready: boolean
  activation_blockers: string[]
}

export type TemplateListResponse = {
  data: TemplateSummary[]
  pagination: {
    page: number
    page_size: number
    total_items: number
    total_pages: number
  }
}

export type TemplateCriterionInput = {
  id?: number | null
  title: string
  description?: string | null
  weight_pct: number
  order_index: number
}

export type TemplateQuestionInput = {
  id?: number | null
  criterion_id: number | null
  type: TemplateQuestion['type']
  prompt: string
  placeholder?: string | null
  is_required: boolean
  order_index: number
}

export type TemplateUpsertPayload = {
  name: string
  intended_evaluator: IntendedEvaluator
  likert_scale: LikertScale
  criteria: TemplateCriterionInput[]
  questions: TemplateQuestionInput[]
  version?: number
  intent?: 'activate' | 'save_draft'
}

export type TemplateStatusFilter = 'all' | TemplateStatus

export type TemplateListParams = {
  status?: TemplateStatusFilter
  search?: string
}

export async function listTemplates(params: TemplateListParams): Promise<TemplateListResponse> {
  const query: Record<string, string> = {}
  if (params.status && params.status !== 'all') {
    query.status = params.status
  }
  if (params.search) {
    query.q = params.search
  }
  const response = await apiClient.get<TemplateListResponse>('/api/v1/evaluations/templates', {
    params: query,
  })
  return response.data
}

export async function createTemplate(payload: TemplateUpsertPayload): Promise<TemplateDetail> {
  const response = await apiClient.post<TemplateDetail>('/api/v1/evaluations/templates', payload)
  return response.data
}

export async function updateTemplate(
  templateId: number,
  payload: TemplateUpsertPayload,
): Promise<TemplateDetail> {
  const response = await apiClient.put<TemplateDetail>(
    `/api/v1/evaluations/templates/${templateId}`,
    payload,
  )
  return response.data
}

export async function fetchTemplateDetail(templateId: number): Promise<TemplateDetail> {
  const response = await apiClient.get<TemplateDetail>(
    `/api/v1/evaluations/templates/${templateId}`,
  )
  return response.data
}

export async function archiveTemplate(
  templateId: number,
  confirmationPhrase: string,
): Promise<void> {
  await apiClient.delete(`/api/v1/evaluations/templates/${templateId}`, {
    data: { confirmation_phrase: confirmationPhrase },
  })
}

export async function unarchiveTemplate(templateId: number): Promise<void> {
  await apiClient.post(`/api/v1/evaluations/templates/${templateId}/unarchive`)
}
