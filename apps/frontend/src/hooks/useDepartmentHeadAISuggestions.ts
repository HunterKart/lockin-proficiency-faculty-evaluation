import { useMutation, useQuery } from '@tanstack/react-query'

import {
  generateDepartmentHeadAISuggestions,
  listDepartmentHeadAISuggestionFacultyOptions,
  type DepartmentHeadAISuggestionsGeneratePayload,
} from '@/api/evaluations/ai-suggestions'

const DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY = [
  'evaluations',
  'ai-suggestions',
  'department-head',
] as const

export function useDepartmentHeadAISuggestionFacultyOptions() {
  return useQuery({
    queryKey: [...DEPARTMENT_HEAD_AI_SUGGESTIONS_QUERY_KEY, 'faculty-options'] as const,
    queryFn: listDepartmentHeadAISuggestionFacultyOptions,
  })
}

export function useGenerateDepartmentHeadAISuggestions() {
  return useMutation({
    mutationFn: (payload: DepartmentHeadAISuggestionsGeneratePayload) =>
      generateDepartmentHeadAISuggestions(payload),
  })
}
