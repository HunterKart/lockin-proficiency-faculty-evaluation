import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  createEvaluationPeriod,
  getEvaluationPeriodMeta,
  getTemplateUsage,
  listEvaluationPeriods,
  type AssessmentPeriod,
  type AssignmentRole,
  type CreateEvaluationPeriodPayload,
  type EvaluationPeriodDetail,
  type EvaluationPeriodMeta,
  type EvaluationPeriodSummary,
  type EvaluationTemplateUsage,
} from '@/api/evaluations/periods'

export type EvaluatorRole = AssignmentRole
export type PeriodState = EvaluationPeriodSummary['state']
export type PeriodSummary = EvaluationPeriodSummary
export type PeriodRead = EvaluationPeriodDetail
export type TemplateUsage = EvaluationTemplateUsage
export type AssignmentTemplateSetupInput = CreateEvaluationPeriodPayload['template_setup']
export type AssignmentAssessmentPeriod = AssessmentPeriod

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

export function buildAssignmentTermLabel(
  period: Pick<PeriodSummary, 'school_year_label' | 'semester'>,
) {
  return `${period.school_year_label} · ${period.semester}`
}

export function getAssignmentTemplateRows(period: Pick<PeriodSummary, 'template_setup'>) {
  if (period.template_setup.mode === 'shared') {
    const template = period.template_setup.shared_template
    return [
      {
        role: 'student' as const,
        template_id: template.template_id,
        template_name: template.template_name,
        intended_evaluator: template.intended_evaluator,
      },
      {
        role: 'department_head' as const,
        template_id: template.template_id,
        template_name: template.template_name,
        intended_evaluator: template.intended_evaluator,
      },
    ]
  }

  return [
    {
      role: 'student' as const,
      template_id: period.template_setup.student_template.template_id,
      template_name: period.template_setup.student_template.template_name,
      intended_evaluator: period.template_setup.student_template.intended_evaluator,
    },
    {
      role: 'department_head' as const,
      template_id: period.template_setup.department_head_template.template_id,
      template_name: period.template_setup.department_head_template.template_name,
      intended_evaluator: period.template_setup.department_head_template.intended_evaluator,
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
      queryClient.invalidateQueries({ queryKey: ['evaluations', 'templates'] })
    },
  })

  return {
    periodsQuery,
    periodMetaQuery,
    createPeriod: createMutation.mutateAsync,
    isSaving: createMutation.isPending,
  }
}

export function useTemplateUsage(templateId: number | null) {
  return useQuery({
    queryKey: ['evaluation-template-usage', templateId],
    queryFn: () => getTemplateUsage(templateId as number),
    enabled: templateId != null,
  })
}
