import { apiClient } from '@/api/client'

export type EvaluationPeriodState = 'scheduled' | 'active' | 'ended' | 'archived'
export type AssignmentRole = 'student' | 'department_head'
export type AssessmentPeriod = 'midterm' | 'final'
export type IntendedEvaluator = AssignmentRole | 'shared'
export type AssignmentBatchSemester = '1st Semester' | '2nd Semester' | 'Summer'

export type EvaluationPeriodTemplateSummary = {
  template_id: number
  template_name: string
  intended_evaluator: IntendedEvaluator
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

export type EvaluationPeriodSummary = {
  id: number
  school_year_id: number
  school_year_label: string
  term_id: number
  semester: string
  modality_id: number
  modality_label: string
  assessment_period: AssessmentPeriod
  state: EvaluationPeriodState
  notification_enabled: boolean
  version: number
  start_at: string
  end_at: string
  template_setup: EvaluationPeriodTemplateSetup
}

export type EvaluationPeriodAuditEvent = {
  id: number
  action:
    | 'EVALUATION_ASSIGNMENT_CREATED'
    | 'EVALUATION_ASSIGNMENT_UPDATED'
    | 'EVALUATION_ASSIGNMENT_ARCHIVED'
    | 'EVALUATION_ASSIGNMENT_RESTORED'
  label: string
  actor_name?: string | null
  happened_at: string
  details?: Record<string, unknown> | null
}

export type EvaluationPeriodDetail = EvaluationPeriodSummary & {
  created_at: string
  updated_at: string
  can_edit: boolean
  can_archive: boolean
  can_restore: boolean
  audit_events: EvaluationPeriodAuditEvent[]
}

export type EvaluationPeriodListSummary = {
  total: number
  scheduled: number
  active: number
  ended: number
  archived: number
}

export type EvaluationPeriodListResponse = {
  data: EvaluationPeriodSummary[]
  pagination: {
    page: number
    page_size: number
    total_items: number
    total_pages: number
  }
  summary: EvaluationPeriodListSummary
}

export type EvaluationPeriodMeta = {
  server_now: string
  min_window_days: number
  max_window_days: number
  allowed_assessment_periods: AssessmentPeriod[]
  min_start_lead_hours: number
  action_lock_minutes: number
  default_start_time: string
  default_end_time: string
  min_end_offset_days: number
  default_notification_enabled: boolean
  planner_occupancy: AssignmentPlannerOccupancy
  template_availability: AssignmentTemplateAvailability
}

export type AssignmentTemplateAvailability = {
  has_any_eligible_templates: boolean
  has_shared_templates: boolean
  has_separate_templates: boolean
  shared_count: number
  student_count: number
  department_head_count: number
}

export type AssignmentPlannerOccupiedSlot = {
  school_year_id: number
  school_year_label: string
  year_start: number
  year_end: number
  term_id: number
  semester: AssignmentBatchSemester
  assessment_period: AssessmentPeriod
  period_id: number
}

export type AssignmentPlannerOccupiedWindow = {
  school_year_id: number
  school_year_label: string
  year_start: number
  year_end: number
  term_id: number
  semester: AssignmentBatchSemester
  assessment_period: AssessmentPeriod
  period_id: number
  start_at: string
  end_at: string
}

export type AssignmentPlannerOccupancy = {
  occupied_slots: AssignmentPlannerOccupiedSlot[]
  occupied_windows: AssignmentPlannerOccupiedWindow[]
}

export type EvaluationTemplateUsagePeriod = {
  period_id: number
  period_version: number
  school_year_label: string
  semester: string
  modality_label: string
  assessment_period: AssessmentPeriod
  state: EvaluationPeriodState
  start_at: string
  end_at: string
  template_mode: 'shared' | 'separate'
  affected_roles: AssignmentRole[]
  pinned_template_version_id: number
  pinned_template_version_number: number
  cascade_eligible: boolean
  cascade_lock_message?: string | null
}

export type EvaluationTemplateUsage = {
  template_id: number
  active_count: number
  scheduled_count: number
  periods: EvaluationTemplateUsagePeriod[]
  filter_context: {
    template_id: number
  }
}

export type ListEvaluationPeriodsParams = {
  state?: EvaluationPeriodState | 'all'
  role?: AssignmentRole | 'all'
  school_year_id?: number
  term_id?: number
  modality_id?: number
  assessment_period?: AssessmentPeriod
  template_id?: number
  q?: string
  page?: number
  page_size?: number
}

export type CreateEvaluationPeriodPayload = {
  school_year_id: number
  term_id: number
  modality_id: number
  assessment_period: AssessmentPeriod
  start_at: string
  end_at: string
  notification_enabled: boolean
  confirmation_phrase: 'SCHEDULE'
  template_setup:
    | {
        mode: 'shared'
        shared_template_id: number
      }
    | {
        mode: 'separate'
        student_template_id: number
        department_head_template_id: number
      }
}

export type ValidateEvaluationPeriodPayload = Omit<
  CreateEvaluationPeriodPayload,
  'confirmation_phrase'
>

export type AssignmentBatchSchoolYearSnapshot = {
  school_year_id: number | null
  year_start: number
  year_end: number
  label: string
  auto_created: boolean
}

export type AssignmentBatchSlotPayload = {
  semester: AssignmentBatchSemester
  assessment_period: AssessmentPeriod
  start_at: string
  end_at: string
}

export type ValidateAssignmentBatchPayload = {
  start_school_year_id: number
  academic_year_count: number
  modality_id: number
  shared_template_id: number
  notification_enabled: boolean
  slots: AssignmentBatchSlotPayload[]
}

export type CreateAssignmentBatchPayload = ValidateAssignmentBatchPayload & {
  confirmation_phrase: 'SCHEDULE MULTIPLE'
}

export type AssignmentBatchSlot = {
  semester: AssignmentBatchSemester
  assessment_period: AssessmentPeriod
  assessment_label: string
  first_start_at: string
  first_end_at: string
}

export type AssignmentBatchPreview = {
  start_school_year_id: number
  start_school_year_label: string
  academic_year_count: number
  covered_span_label: string
  modality_id: number
  modality_label: string
  notification_enabled: boolean
  template: EvaluationPeriodTemplateSummary
  covered_school_years: AssignmentBatchSchoolYearSnapshot[]
  auto_created_school_years: AssignmentBatchSchoolYearSnapshot[]
  slots: AssignmentBatchSlot[]
  enabled_slot_count: number
  generated_assignment_count: number
}

export type EvaluationPeriodBatchWindowError = {
  window_index: number
  field?: string | null
  code: string
  message: string
}

export type ReplaceEvaluationPeriodPayload = Omit<
  CreateEvaluationPeriodPayload,
  'confirmation_phrase'
> & {
  version: number
}

export type VersionedEvaluationPeriodActionPayload = {
  version: number
}

export type ArchiveEvaluationPeriodPayload = VersionedEvaluationPeriodActionPayload & {
  confirmation_phrase: 'Archive Assignment'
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
  if (typeof params.modality_id === 'number') {
    query.modality_id = String(params.modality_id)
  }
  if (params.assessment_period) {
    query.assessment_period = params.assessment_period
  }
  if (typeof params.template_id === 'number') {
    query.template_id = String(params.template_id)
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

export async function createEvaluationPeriod(
  payload: CreateEvaluationPeriodPayload,
): Promise<EvaluationPeriodDetail> {
  const response = await apiClient.post<EvaluationPeriodDetail>(
    '/api/v1/evaluations/periods',
    payload,
  )
  return response.data
}

export async function validateEvaluationPeriod(
  payload: ValidateEvaluationPeriodPayload,
): Promise<void> {
  await apiClient.post('/api/v1/evaluations/periods/validate', payload)
}

export async function validateAssignmentBatch(
  payload: ValidateAssignmentBatchPayload,
): Promise<AssignmentBatchPreview> {
  const response = await apiClient.post<AssignmentBatchPreview>(
    '/api/v1/evaluations/periods/batch/validate',
    payload,
  )
  return response.data
}

export async function createAssignmentBatch(
  payload: CreateAssignmentBatchPayload,
): Promise<{ data: EvaluationPeriodSummary[] }> {
  const response = await apiClient.post<{ data: EvaluationPeriodSummary[] }>(
    '/api/v1/evaluations/periods/batch',
    payload,
  )
  return response.data
}

export async function getEvaluationPeriodDetail(periodId: number): Promise<EvaluationPeriodDetail> {
  const response = await apiClient.get<EvaluationPeriodDetail>(
    `/api/v1/evaluations/periods/${periodId}`,
  )
  return response.data
}

export async function replaceEvaluationPeriod(
  periodId: number,
  payload: ReplaceEvaluationPeriodPayload,
): Promise<EvaluationPeriodDetail> {
  const response = await apiClient.put<EvaluationPeriodDetail>(
    `/api/v1/evaluations/periods/${periodId}`,
    payload,
  )
  return response.data
}

export async function archiveEvaluationPeriod(
  periodId: number,
  payload: ArchiveEvaluationPeriodPayload,
): Promise<EvaluationPeriodDetail> {
  const response = await apiClient.post<EvaluationPeriodDetail>(
    `/api/v1/evaluations/periods/${periodId}/archive`,
    payload,
  )
  return response.data
}

export async function restoreEvaluationPeriod(
  periodId: number,
  payload: VersionedEvaluationPeriodActionPayload,
): Promise<EvaluationPeriodDetail> {
  const response = await apiClient.post<EvaluationPeriodDetail>(
    `/api/v1/evaluations/periods/${periodId}/restore`,
    payload,
  )
  return response.data
}

export async function getTemplateUsage(templateId: number): Promise<EvaluationTemplateUsage> {
  const response = await apiClient.get<EvaluationTemplateUsage>(
    `/api/v1/evaluations/templates/${templateId}/usage`,
  )
  return response.data
}
