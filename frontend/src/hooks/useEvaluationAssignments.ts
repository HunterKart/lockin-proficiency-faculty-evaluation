import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import type {
  PeriodCreatePayload,
  PeriodPatchPayload,
  PeriodState,
  TemplateUsage,
} from '@/api/evaluations/assignments'
import {
  cancelEvaluationPeriod,
  createEvaluationPeriod,
  fetchEvaluationPeriodMeta,
  fetchTemplateUsage,
  listEvaluationPeriods,
  updateEvaluationPeriod,
} from '@/api/evaluations/assignments'

const PERIODS_QUERY_KEY = ['evaluations', 'periods'] as const
const TEMPLATE_USAGE_KEY = ['evaluations', 'template-usage'] as const

export const evaluationPeriodsQueryOptions = (params?: {
  state?: PeriodState | 'all'
  page?: number
  pageSize?: number
}) => {
  const queryKey = [
    ...PERIODS_QUERY_KEY,
    params?.state ?? 'all',
    params?.page ?? 1,
    params?.pageSize ?? 20,
  ] as const
  return queryOptions({
    queryKey,
    queryFn: () =>
      listEvaluationPeriods({
        state: params?.state,
        page: params?.page,
        page_size: params?.pageSize,
      }),
    // Keep table content stable while pagination/filter params refetch.
    placeholderData: keepPreviousData,
  })
}

export const templateUsageQueryOptions = (templateId: number) =>
  queryOptions({
    queryKey: [...TEMPLATE_USAGE_KEY, templateId] as const,
    queryFn: () => fetchTemplateUsage(templateId),
  })

export const periodMetaQueryOptions = queryOptions({
  queryKey: [...PERIODS_QUERY_KEY, 'meta'] as const,
  queryFn: () => fetchEvaluationPeriodMeta(),
})

export function useEvaluationAssignments(params?: {
  state?: PeriodState | 'all'
  page?: number
  pageSize?: number
}) {
  const queryClient = useQueryClient()
  const periodsQuery = useQuery(evaluationPeriodsQueryOptions(params))
  const periodMetaQuery = useQuery(periodMetaQueryOptions)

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
    periodMetaQuery,
    createPeriod: createPeriod.mutateAsync,
    updatePeriod: updatePeriod.mutateAsync,
    cancelPeriod: cancelPeriod.mutateAsync,
    isSaving: createPeriod.isPending || updatePeriod.isPending,
    isCancelling: cancelPeriod.isPending,
  }
}

export function useEvaluationPeriodMeta() {
  return useQuery(periodMetaQueryOptions)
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
