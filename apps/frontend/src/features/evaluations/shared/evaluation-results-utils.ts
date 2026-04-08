import type {
  AnalysisResultPeriodMetadata,
  AnalysisResultPeriodRecordMetadata,
} from '@/api/evaluations/analysis'
import { formatDisplayedDashboardScore } from '@/features/evaluations/shared/analysis-dashboard-visuals'

function normalizeAssessmentPeriodLabel(value: string | null | undefined): string {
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

function compactJoin(segments: Array<string | null | undefined>): string {
  return segments
    .map((segment) => (typeof segment === 'string' ? segment.trim() : ''))
    .filter((segment) => segment.length > 0)
    .join(' • ')
}

export function formatNormalizedResultsScore(value: number | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '—'
  }
  return formatDisplayedDashboardScore(value * 100)
}

export function formatResultsNativeScore(value: number | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '—'
  }
  return value
    .toFixed(2)
    .replace(/\.00$/, '.0')
    .replace(/(\.\d)0$/, '$1')
}

export function formatResultsPeriodTerm(period: AnalysisResultPeriodRecordMetadata): string {
  return compactJoin([
    period.school_year_label,
    period.semester,
    period.assessment_period_label ?? normalizeAssessmentPeriodLabel(period.assessment_period),
  ])
}

export function formatResultsOverviewTerm(period: AnalysisResultPeriodMetadata): string {
  return compactJoin([
    period.school_year_label,
    period.semester,
    normalizeAssessmentPeriodLabel(period.assessment_period),
  ])
}

export function buildResultsSearchText(period: AnalysisResultPeriodRecordMetadata): string {
  return compactJoin([
    period.school_year_label,
    period.semester,
    period.assessment_period_label,
    normalizeAssessmentPeriodLabel(period.assessment_period),
    period.period_label,
  ]).toLowerCase()
}

export function getResultsRange(pagination: {
  page: number
  pageSize: number
  totalItems: number
}): { start: number; end: number } {
  if (pagination.totalItems === 0) {
    return { start: 0, end: 0 }
  }

  const start = (pagination.page - 1) * pagination.pageSize + 1
  const end = Math.min(start + pagination.pageSize - 1, pagination.totalItems)

  return { start, end }
}
