import axios from 'axios'

type UnknownRecord = Record<string, unknown>

export type ApiErrorIssue = {
  loc?: Array<string | number>
  msg?: string
  type?: string
  ctx?: UnknownRecord
}

export type ParsedApiError = {
  code: string | null
  message: string | null
  meta: UnknownRecord | null
  requestId: string | null
  issues: ApiErrorIssue[]
}

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseIssues(meta: UnknownRecord | null): ApiErrorIssue[] {
  if (!meta) return []
  const errors = meta.errors
  if (!Array.isArray(errors)) return []
  return errors.filter(isRecord).map((entry) => entry as ApiErrorIssue)
}

export function parseApiError(error: unknown): ParsedApiError {
  if (axios.isAxiosError(error) && isRecord(error.response?.data)) {
    const payload = error.response?.data
    const errorPayload = isRecord(payload.error) ? payload.error : null
    const code = typeof errorPayload?.code === 'string' ? errorPayload.code : null
    const message =
      typeof errorPayload?.message === 'string'
        ? errorPayload.message
        : typeof payload.message === 'string'
          ? payload.message
          : null
    const meta = isRecord(errorPayload?.meta) ? (errorPayload.meta as UnknownRecord) : null
    const requestId =
      typeof payload.requestId === 'string'
        ? payload.requestId
        : typeof (error as { requestId?: unknown }).requestId === 'string'
          ? ((error as { requestId?: unknown }).requestId as string)
          : null

    return { code, message, meta, requestId, issues: parseIssues(meta) }
  }

  if (isRecord(error) && isRecord(error.data)) {
    const payload = error.data
    const errorPayload = isRecord(payload.error) ? payload.error : null
    const code = typeof errorPayload?.code === 'string' ? errorPayload.code : null
    const message =
      typeof errorPayload?.message === 'string'
        ? errorPayload.message
        : typeof payload.message === 'string'
          ? payload.message
          : null
    const meta = isRecord(errorPayload?.meta) ? (errorPayload.meta as UnknownRecord) : null
    const requestId =
      typeof payload.requestId === 'string'
        ? payload.requestId
        : typeof error.requestId === 'string'
          ? error.requestId
          : null

    return { code, message, meta, requestId, issues: parseIssues(meta) }
  }

  return {
    code: null,
    message: null,
    meta: null,
    requestId: null,
    issues: [],
  }
}

export function findIssueMessageForField(
  issues: ApiErrorIssue[],
  fieldCandidates: string[],
): string | null {
  const candidateSet = new Set(fieldCandidates)
  for (const issue of issues) {
    if (!Array.isArray(issue.loc)) continue
    const matched = issue.loc.some((part) => typeof part === 'string' && candidateSet.has(part))
    if (matched && typeof issue.msg === 'string' && issue.msg.trim().length > 0) {
      return issue.msg
    }
  }
  return null
}
