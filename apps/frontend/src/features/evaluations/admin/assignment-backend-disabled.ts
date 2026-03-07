import { keepPreviousData, useQuery } from '@tanstack/react-query'

import {
  getEvaluationPeriodMeta,
  getTemplateUsage,
  listEvaluationPeriods,
  type EvaluationPeriodMeta,
  type EvaluationPeriodSummary,
  type EvaluationPeriodTemplateAssignment,
  type EvaluationTemplateUsage,
} from '@/api/evaluations/periods'

export const ASSIGNMENT_BACKEND_DISABLED_MESSAGE =
  'Evaluation Assignment list and pagination now run on backend data. Create/edit/delete actions remain disabled while the backend rewrite is in progress.'

export type EvaluatorRole = 'student' | 'department_head'
export type PeriodState = 'scheduled' | 'active' | 'ended' | 'archived'
export type AssignmentState = 'scheduled' | 'active' | 'released'
export type AssessmentPeriod = 'midterm' | 'final' | 'summer'

export type PeriodTemplateAssignment = EvaluationPeriodTemplateAssignment
export type PeriodSummary = EvaluationPeriodSummary
export type PeriodRead = EvaluationPeriodSummary
export type TemplateUsage = EvaluationTemplateUsage

export type TemplateAssignmentInput = {
  role: EvaluatorRole
  template_id: number
  force_mismatch?: boolean
  template_name?: string
  intended_evaluator?: EvaluatorRole | 'shared' | null
}

type ListParams = {
  state?: PeriodState | 'all'
  role?: EvaluatorRole | 'all'
  schoolYearId?: number
  page?: number
  pageSize?: number
  termId?: number
  q?: string
}

const WRITE_ACTION_DISABLED_MESSAGE =
  'Evaluation Assignment write actions are temporarily unavailable while backend rewrite is in progress.'

async function rejectWriteAction(..._args: unknown[]): Promise<never> {
  void _args
  throw new Error(WRITE_ACTION_DISABLED_MESSAGE)
}

export function useEvaluationAssignments(params?: ListParams) {
  const page = params?.page ?? 1
  const pageSize = Math.max(1, params?.pageSize ?? 20)
  const state = params?.state ?? 'all'
  const role = params?.role ?? 'all'
  const schoolYearId = params?.schoolYearId
  const termId = params?.termId
  const q = params?.q?.trim() || undefined

  const periodsQuery = useQuery({
    queryKey: [
      'evaluation-periods',
      state,
      role,
      schoolYearId ?? null,
      termId ?? null,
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
        q,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
  })

  const periodMetaQuery = useQuery<EvaluationPeriodMeta>({
    queryKey: ['evaluation-periods-meta'],
    queryFn: getEvaluationPeriodMeta,
  })

  return {
    periodsQuery,
    periodMetaQuery,
    createPeriod: rejectWriteAction,
    updatePeriod: rejectWriteAction,
    cancelPeriod: rejectWriteAction,
    isSaving: false,
    isCancelling: false,
  }
}

export function useTemplateUsage(templateId: number | null) {
  return useQuery({
    queryKey: ['evaluation-template-usage', templateId],
    queryFn: () => getTemplateUsage(templateId as number),
    enabled: templateId != null,
  })
}
