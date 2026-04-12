import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  archiveDepartmentHeadAISuggestionRun,
  deleteDepartmentHeadAISuggestionRun,
  exportDepartmentHeadAISuggestionRunPdf,
  getDepartmentHeadAISuggestionsReadiness,
  generateDepartmentHeadAISuggestions,
  getDepartmentHeadAISuggestionRun,
  listDepartmentHeadAISuggestionFacultyOptions,
  listDepartmentHeadAISuggestionRuns,
  type DepartmentHeadAISuggestionsReadinessParams,
  type DepartmentHeadAISuggestionRunsListParams,
  type DepartmentHeadAISuggestionsGeneratePayload,
} from '@/api/evaluations/ai-suggestions'

const DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY = [
  'evaluations',
  'ai-suggestions',
  'department-head',
] as const

export const departmentHeadAISuggestionRunsQueryOptions = (
  params: DepartmentHeadAISuggestionRunsListParams,
) =>
  queryOptions({
    queryKey: [...DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY, 'runs', params] as const,
    queryFn: () => listDepartmentHeadAISuggestionRuns(params),
    placeholderData: keepPreviousData,
  })

export const departmentHeadAISuggestionRunDetailQueryOptions = (runId: number) =>
  queryOptions({
    queryKey: [...DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY, 'detail', runId] as const,
    queryFn: () => getDepartmentHeadAISuggestionRun(runId),
  })

export const departmentHeadAISuggestionReadinessQueryOptions = (
  params: DepartmentHeadAISuggestionsReadinessParams,
) =>
  queryOptions({
    queryKey: [...DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY, 'readiness', params] as const,
    queryFn: () => getDepartmentHeadAISuggestionsReadiness(params),
  })

export function useDepartmentHeadAISuggestionFacultyOptions() {
  return useQuery({
    queryKey: [...DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY, 'faculty-options'] as const,
    queryFn: listDepartmentHeadAISuggestionFacultyOptions,
  })
}

export function useDepartmentHeadAISuggestionReadiness(
  params: DepartmentHeadAISuggestionsReadinessParams,
  enabled: boolean,
) {
  return useQuery({
    ...departmentHeadAISuggestionReadinessQueryOptions(params),
    enabled,
  })
}

export function useGenerateDepartmentHeadAISuggestions() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: DepartmentHeadAISuggestionsGeneratePayload) =>
      generateDepartmentHeadAISuggestions(payload),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY })
      if (response.saved_suggestion?.id) {
        await queryClient.invalidateQueries({
          queryKey: [
            ...DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY,
            'detail',
            response.saved_suggestion.id,
          ],
        })
      }
    },
  })
}

export function useDepartmentHeadAISuggestionRunMutations() {
  const queryClient = useQueryClient()

  const archiveMutation = useMutation({
    mutationFn: (runId: number) => archiveDepartmentHeadAISuggestionRun(runId),
    onSuccess: async (detail) => {
      queryClient.setQueryData(
        [...DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY, 'detail', detail.id],
        detail,
      )
      await queryClient.invalidateQueries({ queryKey: DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (runId: number) => deleteDepartmentHeadAISuggestionRun(runId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY })
    },
  })

  const exportMutation = useMutation({
    mutationFn: (runId: number) => exportDepartmentHeadAISuggestionRunPdf(runId),
  })

  return {
    archiveRun: archiveMutation.mutateAsync,
    deleteRun: deleteMutation.mutateAsync,
    exportRunPdf: exportMutation.mutateAsync,
    isArchiving: archiveMutation.isPending,
    isDeleting: deleteMutation.isPending,
    isExporting: exportMutation.isPending,
  }
}
