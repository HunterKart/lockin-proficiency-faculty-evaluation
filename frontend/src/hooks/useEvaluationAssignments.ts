import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type {
  PeriodCreatePayload,
  PeriodPatchPayload,
  PeriodState,
  TemplateUsage,
} from '@/api/evaluations/assignments'
import {
  cancelEvaluationPeriod,
  createEvaluationPeriod,
  fetchTemplateUsage,
  listEvaluationPeriods,
  updateEvaluationPeriod,
} from '@/api/evaluations/assignments'

const PERIODS_QUERY_KEY = ['evaluations', 'periods'] as const
const TEMPLATE_USAGE_KEY = ['evaluations', 'template-usage'] as const

export const evaluationPeriodsQueryOptions = (params?: { state?: PeriodState | 'all' }) => {
  const queryKey = [...PERIODS_QUERY_KEY, params?.state ?? 'all'] as const
  return queryOptions({
    queryKey,
    queryFn: () => listEvaluationPeriods({ state: params?.state }),
  })
}

export const templateUsageQueryOptions = (templateId: number) =>
  queryOptions({
    queryKey: [...TEMPLATE_USAGE_KEY, templateId] as const,
    queryFn: () => fetchTemplateUsage(templateId),
  })

export function useEvaluationAssignments(params?: { state?: PeriodState | 'all' }) {
  const queryClient = useQueryClient()
  const periodsQuery = useQuery(evaluationPeriodsQueryOptions(params))

  const createPeriod = useMutation({
    mutationFn: (payload: PeriodCreatePayload) => createEvaluationPeriod(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PERIODS_QUERY_KEY })
    },
  })

  const updatePeriod = useMutation({
    mutationFn: ({ periodId, payload }: { periodId: number; payload: PeriodPatchPayload }) =>
      updateEvaluationPeriod(periodId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PERIODS_QUERY_KEY })
    },
  })

  const cancelPeriod = useMutation({
    mutationFn: (periodId: number) => cancelEvaluationPeriod(periodId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PERIODS_QUERY_KEY })
    },
  })

  return {
    periodsQuery,
    createPeriod: createPeriod.mutateAsync,
    updatePeriod: updatePeriod.mutateAsync,
    cancelPeriod: cancelPeriod.mutateAsync,
    isSaving: createPeriod.isPending || updatePeriod.isPending,
    isCancelling: cancelPeriod.isPending,
  }
}

export function useTemplateUsage(templateId: number | null) {
  const queryKey =
    templateId == null ? TEMPLATE_USAGE_KEY : ([...TEMPLATE_USAGE_KEY, templateId] as const)
  return useQuery<TemplateUsage>({
    queryKey,
    queryFn: () => {
      if (templateId == null) {
        throw new Error('Template usage cannot be fetched without a template id.')
      }
      return fetchTemplateUsage(templateId)
    },
    enabled: templateId != null,
  })
}
