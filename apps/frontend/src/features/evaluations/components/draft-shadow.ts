import type {
  EvaluationDraftResponseInput,
  EvaluationExecutionRole,
} from '@/api/evaluations/execution'

export type EvaluationDraftShadow = {
  role: EvaluationExecutionRole
  evaluationId: number
  responses: EvaluationDraftResponseInput[]
  progressPct: number
  startedAt?: string | null
  savedAt: string
}

function getStorageKey(role: EvaluationExecutionRole, evaluationId: number): string {
  return `evaluation-shadow:${role}:${evaluationId}`
}

export function loadDraftShadow(
  role: EvaluationExecutionRole,
  evaluationId: number,
): EvaluationDraftShadow | null {
  if (typeof window === 'undefined') {
    return null
  }

  const raw = window.localStorage.getItem(getStorageKey(role, evaluationId))
  if (!raw) {
    return null
  }

  try {
    const parsed = JSON.parse(raw) as EvaluationDraftShadow
    if (parsed.role !== role || parsed.evaluationId !== evaluationId) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function saveDraftShadow(shadow: EvaluationDraftShadow): void {
  if (typeof window === 'undefined') {
    return
  }

  window.localStorage.setItem(
    getStorageKey(shadow.role, shadow.evaluationId),
    JSON.stringify(shadow),
  )
}

export function clearDraftShadow(role: EvaluationExecutionRole, evaluationId: number): void {
  if (typeof window === 'undefined') {
    return
  }

  window.localStorage.removeItem(getStorageKey(role, evaluationId))
}
