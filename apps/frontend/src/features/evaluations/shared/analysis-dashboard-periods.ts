import type { AnalysisResultPeriodRecordMetadata } from '@/api/evaluations/analysis'
import type { SelectFieldOption } from '@/components/ui/select-field'

type PeriodRecordLike = {
  period: AnalysisResultPeriodRecordMetadata
}

export type AnalysisRecordSelector = {
  periodId?: number
  scopeId?: number
}

export const DASHBOARD_CLEAR_SEMESTER_VALUE = '__all_semesters__'
export const DASHBOARD_CLEAR_PERIOD_VALUE = '__all_periods__'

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

export function buildDashboardAcademicYearOptions<T extends PeriodRecordLike>(
  records: T[],
): SelectFieldOption[] {
  return Array.from(
    new Map(
      records
        .map((record) => record.period.school_year_label)
        .filter((value): value is string => Boolean(value))
        .map((value) => [value, { value, label: value }]),
    ).values(),
  )
}

export function buildDashboardSemesterOptions<T extends PeriodRecordLike>(
  records: T[],
  academicYear: string,
): SelectFieldOption[] {
  const filteredRecords = academicYear
    ? records.filter((record) => record.period.school_year_label === academicYear)
    : records
  const options = Array.from(
    new Map(
      filteredRecords
        .map((record) => record.period.semester)
        .filter((value): value is string => Boolean(value))
        .map((value) => [value, { value, label: value }]),
    ).values(),
  )

  const hasAcademicYearRollup =
    academicYear.length > 0 &&
    filteredRecords.some(
      (record) =>
        record.period.school_year_label === academicYear &&
        record.period.scope_level === 'academic_year',
    )

  if (!hasAcademicYearRollup) {
    return options
  }

  return [
    {
      value: DASHBOARD_CLEAR_SEMESTER_VALUE,
      label: 'All semesters',
    },
    ...options,
  ]
}

export function buildDashboardAssessmentOptions<T extends PeriodRecordLike>(
  records: T[],
  academicYear: string,
  semester: string,
): SelectFieldOption[] {
  const filteredRecords = records.filter((record) => {
    if (academicYear && record.period.school_year_label !== academicYear) {
      return false
    }
    if (semester && record.period.semester !== semester) {
      return false
    }
    return true
  })

  const options = Array.from(
    new Map(
      filteredRecords
        .map((record) => {
          const value = record.period.assessment_period
          if (!value) {
            return null
          }
          return [
            value,
            {
              value,
              label: record.period.assessment_period_label ?? normalizeAssessmentPeriodLabel(value),
            },
          ] as const
        })
        .filter((entry): entry is readonly [string, SelectFieldOption] => entry !== null)
        .map(([value, option]) => [value, option]),
    ).values(),
  )

  const hasSemesterRollup =
    academicYear.length > 0 &&
    semester.length > 0 &&
    filteredRecords.some(
      (record) =>
        record.period.school_year_label === academicYear &&
        record.period.semester === semester &&
        record.period.scope_level === 'semester',
    )

  if (!hasSemesterRollup) {
    return options
  }

  return [
    {
      value: DASHBOARD_CLEAR_PERIOD_VALUE,
      label: 'All periods',
    },
    ...options,
  ]
}

export function normalizeDashboardSemesterFilterValue(value: string): string {
  return value === DASHBOARD_CLEAR_SEMESTER_VALUE ? '' : value
}

export function normalizeDashboardAssessmentFilterValue(value: string): string {
  return value === DASHBOARD_CLEAR_PERIOD_VALUE ? '' : value
}

export function resolveDashboardPeriodRecord<T extends PeriodRecordLike>(
  records: T[],
  academicYear: string,
  semester: string,
  assessmentPeriod: string,
): T | null {
  if (!academicYear) {
    return null
  }

  if (semester && assessmentPeriod) {
    return (
      records.find(
        (record) =>
          record.period.school_year_label === academicYear &&
          record.period.semester === semester &&
          record.period.assessment_period === assessmentPeriod &&
          record.period.scope_level === 'period',
      ) ?? null
    )
  }

  if (semester) {
    return (
      records.find(
        (record) =>
          record.period.school_year_label === academicYear &&
          record.period.semester === semester &&
          record.period.scope_level === 'semester',
      ) ?? null
    )
  }

  return (
    records.find(
      (record) =>
        record.period.school_year_label === academicYear &&
        record.period.scope_level === 'academic_year',
    ) ?? null
  )
}

export function getAnalysisRecordSelector(
  period: AnalysisResultPeriodRecordMetadata | null | undefined,
): AnalysisRecordSelector {
  if (typeof period?.scope_id === 'number') {
    return { scopeId: period.scope_id }
  }
  if (typeof period?.period_id === 'number') {
    return { periodId: period.period_id }
  }
  return {}
}

export function getAnalysisRecordSelectionKey(
  period: AnalysisResultPeriodRecordMetadata | null | undefined,
): string | null {
  if (typeof period?.scope_id === 'number') {
    return `scope:${period.scope_id}`
  }
  if (typeof period?.period_id === 'number') {
    return `period:${period.period_id}`
  }
  return null
}

export function getCurrentDashboardRecord<T extends PeriodRecordLike>(records: T[]): T | null {
  return records.find((record) => record.period.scope_level === 'period') ?? records[0] ?? null
}
