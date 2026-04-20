import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  discardExecutionDraft,
  getExecutionOverview,
  getExecutionHistoryDetail,
  getExecutionPendingDetail,
  listExecutionHistory,
  listExecutionPending,
  saveExecutionDraft,
  submitExecutionEvaluation,
  type EvaluationDraftUpsertRequest,
  type EvaluationExecutionRole,
  type EvaluationSubmitRequest,
} from '@/api/evaluations/execution'

const EXECUTION_QUERY_KEY = ['me', 'evaluations'] as const

export const evaluationPendingListQueryOptions = (params: {
  role: EvaluationExecutionRole
  page?: number
  page_size?: number
  q?: string
}) =>
  queryOptions({
    queryKey: [...EXECUTION_QUERY_KEY, 'pending', params] as const,
    queryFn: () => listExecutionPending(params),
    placeholderData: keepPreviousData,
  })

export const evaluationOverviewQueryOptions = (params: { role: EvaluationExecutionRole }) =>
  queryOptions({
    queryKey: [...EXECUTION_QUERY_KEY, 'overview', params] as const,
    queryFn: () => getExecutionOverview(params),
  })

export const evaluationPendingDetailQueryOptions = (evaluationId: number) =>
  queryOptions({
    queryKey: [...EXECUTION_QUERY_KEY, 'pending', 'detail', evaluationId] as const,
    queryFn: () => getExecutionPendingDetail(evaluationId),
  })

export const evaluationHistoryListQueryOptions = (params: {
  role: EvaluationExecutionRole
  page?: number
  page_size?: number
  q?: string
  school_year_label?: string
  semester?: string
  assessment_period?: 'midterm' | 'final'
}) =>
  queryOptions({
    queryKey: [...EXECUTION_QUERY_KEY, 'history', params] as const,
    queryFn: () => listExecutionHistory(params),
    placeholderData: keepPreviousData,
  })

export const evaluationHistoryDetailQueryOptions = (submissionId: number) =>
  queryOptions({
    queryKey: [...EXECUTION_QUERY_KEY, 'history', 'detail', submissionId] as const,
    queryFn: () => getExecutionHistoryDetail(submissionId),
  })

export function useEvaluationPendingList(params: {
  role: EvaluationExecutionRole
  page?: number
  page_size?: number
  q?: string
}) {
  return useQuery(evaluationPendingListQueryOptions(params))
}

export function useEvaluationOverview(params: { role: EvaluationExecutionRole }) {
  return useQuery(evaluationOverviewQueryOptions(params))
}

export function useEvaluationPendingDetail(evaluationId: number | null) {
  return useQuery({
    ...evaluationPendingDetailQueryOptions(evaluationId ?? 0),
    enabled: evaluationId != null,
  })
}

export function useEvaluationHistoryList(params: {
  role: EvaluationExecutionRole
  page?: number
  page_size?: number
  q?: string
  school_year_label?: string
  semester?: string
  assessment_period?: 'midterm' | 'final'
}) {
  return useQuery(evaluationHistoryListQueryOptions(params))
}

export function useEvaluationHistoryDetail(submissionId: number | null) {
  return useQuery({
    ...evaluationHistoryDetailQueryOptions(submissionId ?? 0),
    enabled: submissionId != null,
  })
}

export function useEvaluationExecutionMutations() {
  const queryClient = useQueryClient()

  const saveDraftMutation = useMutation({
    mutationFn: ({
      evaluationId,
      payload,
    }: {
      evaluationId: number
      payload: EvaluationDraftUpsertRequest
    }) => saveExecutionDraft(evaluationId, payload),
    onSuccess: (draftState, variables) => {
      queryClient.setQueryData(
        [...EXECUTION_QUERY_KEY, 'pending', 'detail', variables.evaluationId],
        (current) => {
          if (!current || typeof current !== 'object') {
            return current
          }
          return {
            ...current,
            draft: draftState,
            draft_saved_at: draftState.draft_saved_at,
            progress_pct: draftState.progress_pct,
            status: 'started',
          }
        },
      )
      queryClient.invalidateQueries({ queryKey: [...EXECUTION_QUERY_KEY, 'pending'] })
    },
  })

  const discardDraftMutation = useMutation({
    mutationFn: ({ evaluationId }: { evaluationId: number }) => discardExecutionDraft(evaluationId),
    onSuccess: (_, variables) => {
      queryClient.setQueryData(
        [...EXECUTION_QUERY_KEY, 'pending', 'detail', variables.evaluationId],
        (current) => {
          if (!current || typeof current !== 'object') {
            return current
          }
          return {
            ...current,
            draft: null,
            draft_saved_at: null,
            progress_pct: 0,
          }
        },
      )
      queryClient.invalidateQueries({ queryKey: [...EXECUTION_QUERY_KEY, 'pending'] })
    },
  })

  const submitMutation = useMutation({
    mutationFn: ({
      evaluationId,
      payload,
    }: {
      evaluationId: number
      payload: EvaluationSubmitRequest
    }) => submitExecutionEvaluation(evaluationId, payload),
    onSuccess: (result, variables) => {
      if (result.outcome !== 'submitted') {
        return
      }
      queryClient.invalidateQueries({ queryKey: EXECUTION_QUERY_KEY })
      queryClient.setQueryData(
        [...EXECUTION_QUERY_KEY, 'pending', 'detail', variables.evaluationId],
        (current) => {
          if (!current || typeof current !== 'object') {
            return current
          }
          return {
            ...current,
            draft: null,
            draft_saved_at: null,
            progress_pct: 100,
            status: 'submitted',
            can_submit: false,
          }
        },
      )
    },
  })

  return {
    saveDraft: saveDraftMutation.mutateAsync,
    discardDraft: discardDraftMutation.mutateAsync,
    submitEvaluation: submitMutation.mutateAsync,
    isSavingDraft: saveDraftMutation.isPending,
    isDiscardingDraft: discardDraftMutation.isPending,
    isSubmittingEvaluation: submitMutation.isPending,
  }
}
