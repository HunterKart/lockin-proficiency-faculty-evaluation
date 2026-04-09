import type {
  AnalysisResultPeriodMetadata,
  AnalysisResultPeriodRecordMetadata,
} from '@/api/evaluations/analysis'
import {
  toReportCenterPeriod,
  toReportCenterSemester,
} from '@/features/evaluations/shared/report-center-prefill'
import { formatDisplayedDashboardScore } from '@/features/evaluations/shared/analysis-dashboard-visuals'

export type ResultsFeedbackTabValue = 'all' | 'positive' | 'neutral' | 'negative'
export type ResultsFeedbackPages = Record<ResultsFeedbackTabValue, number>

export const RESULTS_RATING_SCALE_LEGEND_ITEMS = [
  { label: 'Excellence', minimum: 4.2, range: '4.20 - 5.00', tone: 'primary' },
  { label: 'Very Satisfactory', minimum: 3.4, range: '3.40 - 4.19', tone: 'emerald' },
  { label: 'Satisfactory', minimum: 2.6, range: '2.60 - 3.39', tone: 'sky' },
  { label: 'Not Bad', minimum: 1.8, range: '1.80 - 2.59', tone: 'amber' },
  { label: 'Need Improvement', minimum: 1.0, range: '1.00 - 1.79', tone: 'rose' },
] as const

function getResultsLegendToneStyles(
  tone: (typeof RESULTS_RATING_SCALE_LEGEND_ITEMS)[number]['tone'],
): {
  badge: string
  card: string
  label: string
  range: string
  swatch: string
} {
  if (tone === 'primary') {
    return {
      badge: 'border-primary/25 bg-primary/10 text-primary',
      card: 'border-primary/20 bg-primary/6',
      label: 'text-primary',
      range: 'text-primary',
      swatch: 'bg-primary',
    }
  }
  if (tone === 'emerald') {
    return {
      badge:
        'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200',
      card: 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/25 dark:bg-emerald-500/8',
      label: 'text-emerald-700 dark:text-emerald-200',
      range: 'text-emerald-700 dark:text-emerald-200',
      swatch: 'bg-emerald-500',
    }
  }
  if (tone === 'sky') {
    return {
      badge:
        'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200',
      card: 'border-sky-200 bg-sky-50/70 dark:border-sky-500/25 dark:bg-sky-500/8',
      label: 'text-sky-700 dark:text-sky-200',
      range: 'text-sky-700 dark:text-sky-200',
      swatch: 'bg-sky-500',
    }
  }
  if (tone === 'amber') {
    return {
      badge:
        'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200',
      card: 'border-amber-200 bg-amber-50/70 dark:border-amber-500/25 dark:bg-amber-500/8',
      label: 'text-amber-700 dark:text-amber-200',
      range: 'text-amber-700 dark:text-amber-200',
      swatch: 'bg-amber-500',
    }
  }
  return {
    badge:
      'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200',
    card: 'border-rose-200 bg-rose-50/70 dark:border-rose-500/25 dark:bg-rose-500/8',
    label: 'text-rose-700 dark:text-rose-200',
    range: 'text-rose-700 dark:text-rose-200',
    swatch: 'bg-rose-500',
  }
}

export function getResultsVerdictToneClasses(label: string | null | undefined): string {
  if (!label) {
    return 'border-border bg-muted/40 text-muted-foreground'
  }

  const tone = RESULTS_RATING_SCALE_LEGEND_ITEMS.find((item) => item.label === label)?.tone
  return getResultsLegendToneStyles(tone ?? 'primary').badge
}

export function getResultsVerdictTextClasses(label: string | null | undefined): string {
  if (!label) {
    return 'text-muted-foreground'
  }

  const tone = RESULTS_RATING_SCALE_LEGEND_ITEMS.find((item) => item.label === label)?.tone
  return getResultsLegendToneStyles(tone ?? 'primary').label
}

export function getResultsLegendItemStyles(
  label: (typeof RESULTS_RATING_SCALE_LEGEND_ITEMS)[number]['label'],
): ReturnType<typeof getResultsLegendToneStyles> {
  const item = RESULTS_RATING_SCALE_LEGEND_ITEMS.find((entry) => entry.label === label)
  return getResultsLegendToneStyles(item?.tone ?? 'primary')
}

export function createDefaultResultsFeedbackPages(): ResultsFeedbackPages {
  return {
    all: 0,
    positive: 0,
    neutral: 0,
    negative: 0,
  }
}

export function formatResultsAssessmentPeriodLabel(value: string | null | undefined): string {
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

export function formatResultsNativeScoreWithScale(
  value: number | null | undefined,
  scaleMax: number | null | undefined,
): string {
  if (
    typeof value !== 'number' ||
    Number.isNaN(value) ||
    typeof scaleMax !== 'number' ||
    Number.isNaN(scaleMax)
  ) {
    return formatResultsNativeScore(value)
  }

  return `${formatResultsNativeScore(value)} / ${formatResultsNativeScore(scaleMax)}`
}

export function formatResultsQualitativeScore(value: number | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '—'
  }

  return `${formatResultsNativeScore(value)} / 1.0`
}

function normalizeNativeScoreToFivePointScale(value: number, scaleMax: number): number | null {
  if (scaleMax <= 1) {
    return null
  }

  return 1 + ((value - 1) / (scaleMax - 1)) * 4
}

function getResultsVerdictLabel(scoreOnFivePointScale: number | null): string | null {
  if (typeof scoreOnFivePointScale !== 'number' || Number.isNaN(scoreOnFivePointScale)) {
    return null
  }

  return (
    RESULTS_RATING_SCALE_LEGEND_ITEMS.find((item) => scoreOnFivePointScale >= item.minimum)
      ?.label ??
    RESULTS_RATING_SCALE_LEGEND_ITEMS.at(-1)?.label ??
    null
  )
}

export function getResultsVerdictLabelForNativeScore(
  value: number | null | undefined,
  scaleMax: number | null | undefined,
): string | null {
  if (
    typeof value !== 'number' ||
    Number.isNaN(value) ||
    typeof scaleMax !== 'number' ||
    Number.isNaN(scaleMax)
  ) {
    return null
  }

  if (scaleMax === 5) {
    return getResultsVerdictLabel(value)
  }

  return getResultsVerdictLabel(normalizeNativeScoreToFivePointScale(value, scaleMax))
}

export function getResultsVerdictLabelForNormalizedScore(
  value: number | null | undefined,
): string | null {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return null
  }

  return getResultsVerdictLabel(1 + value * 4)
}

export function formatResultsPeriodTerm(period: AnalysisResultPeriodRecordMetadata): string {
  if (period.scope_label) {
    return period.scope_label
  }
  return compactJoin([
    period.school_year_label,
    period.semester,
    period.assessment_period_label ?? formatResultsAssessmentPeriodLabel(period.assessment_period),
  ])
}

export function formatResultsOverviewTerm(period: AnalysisResultPeriodMetadata): string {
  if (period.scope_label) {
    return period.scope_label
  }
  return compactJoin([
    period.school_year_label,
    period.semester,
    formatResultsAssessmentPeriodLabel(period.assessment_period),
  ])
}

export function buildResultsSearchText(period: AnalysisResultPeriodRecordMetadata): string {
  return compactJoin(
    Array.from(
      new Set([
        period.scope_label,
        period.school_year_label,
        period.semester,
        period.assessment_period_label,
        formatResultsAssessmentPeriodLabel(period.assessment_period),
        period.period_label,
      ]),
    ),
  ).toLowerCase()
}

export function toReportCenterSemesterFromAnalysisPeriod(
  period: AnalysisResultPeriodMetadata | AnalysisResultPeriodRecordMetadata,
): string {
  if (period.scope_level === 'academic_year') {
    return 'all-semester'
  }
  return toReportCenterSemester(period.semester ?? '')
}

export function toReportCenterPeriodFromAnalysisPeriod(
  period: AnalysisResultPeriodMetadata | AnalysisResultPeriodRecordMetadata,
): string {
  if (period.scope_level === 'academic_year' || period.scope_level === 'semester') {
    return 'all-period'
  }
  return toReportCenterPeriod(period.assessment_period ?? '')
}
