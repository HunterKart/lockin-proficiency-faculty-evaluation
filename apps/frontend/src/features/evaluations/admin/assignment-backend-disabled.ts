import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  archiveEvaluationPeriod,
  createAssignmentBatch,
  createEvaluationPeriod,
  getEvaluationPeriodDetail,
  getEvaluationPeriodMeta,
  getTemplateUsage,
  listEvaluationPeriods,
  replaceEvaluationPeriod,
  restoreEvaluationPeriod,
  validateAssignmentBatch,
  validateEvaluationPeriod,
  type AssessmentPeriod,
  type AssignmentRole,
  type ArchiveEvaluationPeriodPayload,
  type AssignmentBatchPreview,
  type AssignmentBatchSemester,
  type AssignmentBatchSlotPayload,
  type CreateAssignmentBatchPayload,
  type CreateEvaluationPeriodPayload,
  type EvaluationPeriodDetail,
  type EvaluationPeriodListSummary,
  type EvaluationPeriodMeta,
  type EvaluationPeriodSummary,
  type EvaluationTemplateUsage,
  type IntendedEvaluator,
  type ReplaceEvaluationPeriodPayload,
  type ValidateAssignmentBatchPayload,
  type ValidateEvaluationPeriodPayload,
  type VersionedEvaluationPeriodActionPayload,
} from '@/api/evaluations/periods'

export type EvaluatorRole = AssignmentRole
export type PeriodState = EvaluationPeriodSummary['state']
export type PeriodSummary = EvaluationPeriodSummary
export type PeriodRead = EvaluationPeriodDetail
export type PeriodListSummary = EvaluationPeriodListSummary
export type TemplateUsage = EvaluationTemplateUsage
export type AssignmentTemplateSetupInput = CreateEvaluationPeriodPayload['template_setup']
export type AssignmentAssessmentPeriod = AssessmentPeriod
export type AssignmentValidationInput = ValidateEvaluationPeriodPayload
export type AssignmentReplaceInput = ReplaceEvaluationPeriodPayload
export type AssignmentVersionedActionInput = VersionedEvaluationPeriodActionPayload
export type AssignmentArchiveActionInput = ArchiveEvaluationPeriodPayload
export type RecurringAssignmentPlanSemester = AssignmentBatchSemester
export type RecurringAssignmentPlanSlotInput = AssignmentBatchSlotPayload
export type RecurringAssignmentPlanValidateInput = ValidateAssignmentBatchPayload
export type RecurringAssignmentPlanCreateInput = CreateAssignmentBatchPayload
export type RecurringAssignmentPlanPreview = AssignmentBatchPreview
export type AssignmentTemplateDisplayRow = {
  id: string
  templateId: number
  templateName: string
  intendedEvaluator: IntendedEvaluator
  audienceLabel: 'Student' | 'Department Head' | 'Shared'
}

type ListParams = {
  state?: PeriodState | 'all'
  role?: EvaluatorRole | 'all'
  schoolYearId?: number
  termId?: number
  modalityId?: number
  assessmentPeriod?: AssessmentPeriod
  templateId?: number
  page?: number
  pageSize?: number
  q?: string
}

const PERIODS_QUERY_KEY = ['evaluation-periods'] as const
const PERIOD_META_QUERY_KEY = ['evaluation-periods-meta'] as const
const PERIOD_DETAIL_QUERY_KEY = ['evaluation-period'] as const

export function buildAssignmentTermLabel(
  period: Pick<PeriodSummary, 'school_year_label' | 'semester'>,
) {
  return `${period.school_year_label} · ${period.semester}`
}

export function getAssignmentTemplateRows(
  period: Pick<PeriodSummary, 'template_setup'>,
): AssignmentTemplateDisplayRow[] {
  if (period.template_setup.mode === 'shared') {
    const template = period.template_setup.shared_template
    return [
      {
        id: `shared-${template.template_id}`,
        templateId: template.template_id,
        templateName: template.template_name,
        intendedEvaluator: template.intended_evaluator,
        audienceLabel: 'Shared' as const,
      },
    ]
  }

  return [
    {
      id: `student-${period.template_setup.student_template.template_id}`,
      templateId: period.template_setup.student_template.template_id,
      templateName: period.template_setup.student_template.template_name,
      intendedEvaluator: period.template_setup.student_template.intended_evaluator,
      audienceLabel: 'Student' as const,
    },
    {
      id: `department-head-${period.template_setup.department_head_template.template_id}`,
      templateId: period.template_setup.department_head_template.template_id,
      templateName: period.template_setup.department_head_template.template_name,
      intendedEvaluator: period.template_setup.department_head_template.intended_evaluator,
      audienceLabel: 'Department Head' as const,
    },
  ]
}

export function useEvaluationAssignments(params?: ListParams) {
  const queryClient = useQueryClient()
  const page = params?.page ?? 1
  const pageSize = Math.max(1, params?.pageSize ?? 20)
  const state = params?.state ?? 'all'
  const role = params?.role ?? 'all'
  const schoolYearId = params?.schoolYearId
  const termId = params?.termId
  const modalityId = params?.modalityId
  const assessmentPeriod = params?.assessmentPeriod
  const templateId = params?.templateId
  const q = params?.q?.trim() || undefined

  const periodsQuery = useQuery({
    queryKey: [
      ...PERIODS_QUERY_KEY,
      state,
      role,
      schoolYearId ?? null,
      termId ?? null,
      modalityId ?? null,
      assessmentPeriod ?? null,
      templateId ?? null,
      q ?? '',
      page,
      pageSize,
    ],
    queryFn: () =>
      listEvaluationPeriods({
        state,
        role,
        school_year_id: schoolYearId,
        term_id: termId,
        modality_id: modalityId,
        assessment_period: assessmentPeriod,
        template_id: templateId,
        q,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
  })

  const periodMetaQuery = useQuery<EvaluationPeriodMeta>({
    queryKey: PERIOD_META_QUERY_KEY,
    queryFn: getEvaluationPeriodMeta,
  })

  const createMutation = useMutation({
    mutationFn: (payload: CreateEvaluationPeriodPayload) => createEvaluationPeriod(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PERIODS_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: PERIOD_META_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: ['evaluations', 'templates'] })
    },
  })
  const validateMutation = useMutation({
    mutationFn: (payload: ValidateEvaluationPeriodPayload) => validateEvaluationPeriod(payload),
  })

  return {
    periodsQuery,
    periodMetaQuery,
    createPeriod: createMutation.mutateAsync,
    validatePeriod: validateMutation.mutateAsync,
    isSaving: createMutation.isPending,
    isValidatingSchedule: validateMutation.isPending,
  }
}

export function useEvaluationAssignmentBatches() {
  const queryClient = useQueryClient()
  const createMutation = useMutation({
    mutationFn: (payload: CreateAssignmentBatchPayload) => createAssignmentBatch(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PERIODS_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: PERIOD_META_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: ['academic', 'terms'] })
      queryClient.invalidateQueries({ queryKey: ['academic', 'school-years'] })
      queryClient.invalidateQueries({ queryKey: ['evaluations', 'templates'] })
    },
  })
  const validateMutation = useMutation({
    mutationFn: (payload: ValidateAssignmentBatchPayload) => validateAssignmentBatch(payload),
  })

  return {
    createAssignmentBatch: createMutation.mutateAsync,
    validateAssignmentBatch: validateMutation.mutateAsync,
    isCreatingRecurringPlan: createMutation.isPending,
    isValidatingRecurringPlan: validateMutation.isPending,
  }
}

export function useTemplateUsage(templateId: number | null) {
  return useQuery({
    queryKey: ['evaluation-template-usage', templateId],
    queryFn: () => getTemplateUsage(templateId as number),
    enabled: templateId != null,
  })
}

export function useEvaluationAssignmentDetail(periodId: number | null) {
  const queryClient = useQueryClient()
  const detailQuery = useQuery({
    queryKey: [...PERIOD_DETAIL_QUERY_KEY, periodId],
    queryFn: () => getEvaluationPeriodDetail(periodId as number),
    enabled: periodId != null,
  })

  const invalidateAssignmentQueries = () => {
    queryClient.invalidateQueries({ queryKey: PERIODS_QUERY_KEY })
    queryClient.invalidateQueries({ queryKey: PERIOD_META_QUERY_KEY })
    queryClient.invalidateQueries({ queryKey: PERIOD_DETAIL_QUERY_KEY })
    queryClient.invalidateQueries({ queryKey: ['evaluation-template-usage'] })
    queryClient.invalidateQueries({ queryKey: ['evaluations', 'templates'] })
  }

  const replaceMutation = useMutation({
    mutationFn: ({
      periodId,
      payload,
    }: {
      periodId: number
      payload: ReplaceEvaluationPeriodPayload
    }) => replaceEvaluationPeriod(periodId, payload),
    onSuccess: invalidateAssignmentQueries,
  })

  const archiveMutation = useMutation({
    mutationFn: ({
      periodId,
      payload,
    }: {
      periodId: number
      payload: ArchiveEvaluationPeriodPayload
    }) => archiveEvaluationPeriod(periodId, payload),
    onSuccess: invalidateAssignmentQueries,
  })

  const restoreMutation = useMutation({
    mutationFn: ({
      periodId,
      payload,
    }: {
      periodId: number
      payload: VersionedEvaluationPeriodActionPayload
    }) => restoreEvaluationPeriod(periodId, payload),
    onSuccess: invalidateAssignmentQueries,
  })

  return {
    detailQuery,
    replacePeriod: replaceMutation.mutateAsync,
    archivePeriod: archiveMutation.mutateAsync,
    restorePeriod: restoreMutation.mutateAsync,
    isReplacing: replaceMutation.isPending,
    isArchiving: archiveMutation.isPending,
    isRestoring: restoreMutation.isPending,
  }
}
