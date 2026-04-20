import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  archiveFacultyAISuggestionRun,
  deleteFacultyAISuggestionRun,
  exportFacultyAISuggestionRunPdf,
  getFacultyAISuggestionsReadiness,
  generateFacultyAISuggestions,
  getFacultyAISuggestionRun,
  listFacultyAISuggestionRuns,
  type FacultyAISuggestionsReadinessParams,
  type FacultyAISuggestionRunsListParams,
  type FacultyAISuggestionsGeneratePayload,
} from '@/api/evaluations/ai-suggestions'

const FACULTY_AI_SUGGESTIONS_QUERY_KEY = ['evaluations', 'ai-suggestions', 'faculty'] as const

export const facultyAISuggestionRunsQueryOptions = (params: FacultyAISuggestionRunsListParams) =>
  queryOptions({
    queryKey: [...FACULTY_AI_SUGGESTIONS_QUERY_KEY, 'runs', params] as const,
    queryFn: () => listFacultyAISuggestionRuns(params),
    placeholderData: keepPreviousData,
  })

export const facultyAISuggestionRunDetailQueryOptions = (runId: number) =>
  queryOptions({
    queryKey: [...FACULTY_AI_SUGGESTIONS_QUERY_KEY, 'detail', runId] as const,
    queryFn: () => getFacultyAISuggestionRun(runId),
  })

export const facultyAISuggestionReadinessQueryOptions = (
  params: FacultyAISuggestionsReadinessParams,
) =>
  queryOptions({
    queryKey: [...FACULTY_AI_SUGGESTIONS_QUERY_KEY, 'readiness', params] as const,
    queryFn: () => getFacultyAISuggestionsReadiness(params),
  })

export function useFacultyAISuggestionReadiness(
  params: FacultyAISuggestionsReadinessParams,
  enabled: boolean,
) {
  return useQuery({
    ...facultyAISuggestionReadinessQueryOptions(params),
    enabled,
  })
}

export function useGenerateFacultyAISuggestions() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: FacultyAISuggestionsGeneratePayload) =>
      generateFacultyAISuggestions(payload),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: FACULTY_AI_SUGGESTIONS_QUERY_KEY })
      if (response.saved_suggestion?.id) {
        await queryClient.invalidateQueries({
          queryKey: [...FACULTY_AI_SUGGESTIONS_QUERY_KEY, 'detail', response.saved_suggestion.id],
        })
      }
    },
  })
}

export function useFacultyAISuggestionRunMutations() {
  const queryClient = useQueryClient()

  const archiveMutation = useMutation({
    mutationFn: (runId: number) => archiveFacultyAISuggestionRun(runId),
    onSuccess: async (detail) => {
      queryClient.setQueryData([...FACULTY_AI_SUGGESTIONS_QUERY_KEY, 'detail', detail.id], detail)
      await queryClient.invalidateQueries({ queryKey: FACULTY_AI_SUGGESTIONS_QUERY_KEY })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (runId: number) => deleteFacultyAISuggestionRun(runId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: FACULTY_AI_SUGGESTIONS_QUERY_KEY })
    },
  })

  const exportMutation = useMutation({
    mutationFn: (runId: number) => exportFacultyAISuggestionRunPdf(runId),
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
