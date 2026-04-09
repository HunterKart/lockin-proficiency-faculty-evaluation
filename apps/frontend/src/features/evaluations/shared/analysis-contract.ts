import { parseApiError } from '@/lib/api-error'
import type {
  AnalysisResultEmptyReason,
  AnalysisResultEvaluatorSource,
  AnalysisResultPeriodMetadata,
  AnalysisResultUiEvaluatorSource as ApiAnalysisResultUiEvaluatorSource,
  AnalysisRunStatus,
  AnalysisScoreComposition,
  AnalysisSentimentLabel,
} from '@/api/evaluations/analysis'

export type AnalysisResultUiEvaluatorSource = ApiAnalysisResultUiEvaluatorSource

export const ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS: Array<{
  value: AnalysisResultUiEvaluatorSource
  label: string
}> = [
  { value: 'combined', label: 'Combined' },
  { value: 'students', label: 'Students' },
  { value: 'dept_head', label: 'Dept. Head' },
]

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export function toAnalysisApiEvaluatorSource(
  value: AnalysisResultUiEvaluatorSource,
): AnalysisResultEvaluatorSource {
  if (value === 'students') {
    return 'student'
  }
  if (value === 'dept_head') {
    return 'department_head'
  }
  return 'combined'
}

export function toAnalysisUiEvaluatorSource(
  value: AnalysisResultEvaluatorSource,
): AnalysisResultUiEvaluatorSource {
  if (value === 'student') {
    return 'students'
  }
  if (value === 'department_head') {
    return 'dept_head'
  }
  return 'combined'
}

export function formatAnalysisRunStatus(status: AnalysisRunStatus | null | undefined): string {
  if (!status) {
    return 'Unknown'
  }
  return status
    .split('_')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ')
}

export function formatAnalysisAssessmentPeriodLabel(
  value: string | null | undefined,
): string {
  if (!value) {
    return ''
  }

  const normalized = value.trim().toLowerCase()
  if (normalized === 'final' || normalized === 'finals') {
    return 'Finals'
  }
  if (normalized === 'midterm') {
    return 'Midterm'
  }

  return value.trim()
}

export function formatAnalysisScore(value: number | null | undefined): string {
  if (typeof value !== 'number') {
    return '—'
  }
  return value.toFixed(2)
}

export function formatAnalysisNormalizedScore(value: number | null | undefined): string {
  if (typeof value !== 'number') {
    return '—'
  }
  return `${(value * 100).toFixed(1)}%`
}

export function formatAnalysisCount(value: number | null | undefined): string {
  if (typeof value !== 'number') {
    return '0'
  }
  return new Intl.NumberFormat('en-US').format(value)
}

export function formatAnalysisSentiment(value: AnalysisSentimentLabel | null | undefined): string {
  if (!value) {
    return 'Not available'
  }
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function formatAnalysisScoreComposition(
  value: AnalysisScoreComposition | null | undefined,
): string {
  if (!value) {
    return 'Not available'
  }
  return value
    .split('_')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ')
}

export function formatAnalysisEmptyStateReason(
  reason: AnalysisResultEmptyReason | null | undefined,
): string {
  if (reason === 'no_results_for_filter') {
    return 'No results match the selected evaluator source yet.'
  }
  if (reason === 'no_scope_results') {
    return 'This scope does not have materialized analysis results yet.'
  }
  return 'No completed analysis run is available for this view yet.'
}

export function formatAnalysisTimestamp(value: string | null | undefined): string {
  if (!value) {
    return '—'
  }
  return DATE_TIME_FORMATTER.format(new Date(value))
}

export function formatAnalysisPeriodLine(period: AnalysisResultPeriodMetadata): string {
  const segments = [
    period.period_label,
    period.school_year_label,
    period.semester,
    formatAnalysisAssessmentPeriodLabel(period.assessment_period),
  ]
    .filter(
      (segment): segment is string => typeof segment === 'string' && segment.trim().length > 0,
    )
    .map((segment) => segment.trim())

  return segments.length > 0 ? segments.join(' · ') : 'Latest visible analysis run'
}

export function resolveAnalysisErrorMessage(error: unknown, fallback: string): string {
  const parsed = parseApiError(error)
  if (parsed.message) {
    return parsed.requestId ? `${parsed.message} Reference ID: ${parsed.requestId}` : parsed.message
  }
  return fallback
}

export function getAnalysisRunStatusToneClassName(status: AnalysisRunStatus): string {
  if (status === 'completed') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
  }
  if (status === 'completed_partial') {
    return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
  }
  if (status === 'failed') {
    return 'border-destructive/30 bg-destructive/10 text-destructive'
  }
  return 'border-border bg-muted/40 text-muted-foreground'
}
