import type {
  AnalysisRecordFilterOptions,
  AnalysisResultPeriodRecordMetadata,
} from '@/api/evaluations/analysis'
import type { SelectFieldOption } from '@/components/ui/select-field'

type PeriodRecordLike = {
  period: AnalysisResultPeriodRecordMetadata
}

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

export function buildDashboardAcademicYearOptionsFromFilters(
  filters: AnalysisRecordFilterOptions | null | undefined,
): SelectFieldOption[] {
  return (filters?.school_year_labels ?? []).map((value) => ({
    value,
    label: value,
  }))
}

export function buildDashboardSemesterOptions<T extends PeriodRecordLike>(
  records: T[],
  academicYear: string,
): SelectFieldOption[] {
  const filteredRecords = academicYear
    ? records.filter((record) => record.period.school_year_label === academicYear)
    : records

  return Array.from(
    new Map(
      filteredRecords
        .map((record) => record.period.semester)
        .filter((value): value is string => Boolean(value))
        .map((value) => [value, { value, label: value }]),
    ).values(),
  )
}

export function buildDashboardSemesterOptionsFromFilters(
  filters: AnalysisRecordFilterOptions | null | undefined,
): SelectFieldOption[] {
  return (filters?.semesters ?? []).map((value) => ({
    value,
    label: value,
  }))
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

  return Array.from(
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
}

export function buildDashboardAssessmentOptionsFromFilters(
  filters: AnalysisRecordFilterOptions | null | undefined,
): SelectFieldOption[] {
  return (filters?.assessment_periods ?? []).map((value) => ({
    value,
    label: normalizeAssessmentPeriodLabel(value),
  }))
}

export function resolveDashboardPeriodRecord<T extends PeriodRecordLike>(
  records: T[],
  academicYear: string,
  semester: string,
  assessmentPeriod: string,
): T | null {
  return (
    records.find((record) => {
      if (academicYear && record.period.school_year_label !== academicYear) {
        return false
      }
      if (semester && record.period.semester !== semester) {
        return false
      }
      if (assessmentPeriod && record.period.assessment_period !== assessmentPeriod) {
        return false
      }
      return true
    }) ?? null
  )
}
