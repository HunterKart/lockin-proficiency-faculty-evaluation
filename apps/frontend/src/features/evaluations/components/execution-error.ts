import type { EvaluationExecutionApiError } from '@/api/evaluations/execution'

export function formatEvaluationExecutionError(error: unknown, fallback: string): string {
  const apiError = error as EvaluationExecutionApiError | undefined
  const message = apiError?.message?.trim()
  if (message) {
    return apiError?.requestId ? `${message} Reference ID: ${apiError.requestId}` : message
  }
  return fallback
}
