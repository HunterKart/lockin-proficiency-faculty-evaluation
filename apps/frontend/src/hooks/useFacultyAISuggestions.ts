import { useMutation } from '@tanstack/react-query'

import {
  generateFacultyAISuggestions,
  type FacultyAISuggestionsGeneratePayload,
} from '@/api/evaluations/ai-suggestions'

export function useGenerateFacultyAISuggestions() {
  return useMutation({
    mutationFn: (payload: FacultyAISuggestionsGeneratePayload) =>
      generateFacultyAISuggestions(payload),
  })
}
