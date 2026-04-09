import { describe, expect, it } from 'vitest'

import type { AnalysisResultPeriodRecordMetadata } from '@/api/evaluations/analysis'

import {
  DASHBOARD_CLEAR_PERIOD_VALUE,
  DASHBOARD_CLEAR_SEMESTER_VALUE,
  buildDashboardAssessmentOptions,
  buildDashboardSemesterOptions,
  normalizeDashboardAssessmentFilterValue,
  normalizeDashboardSemesterFilterValue,
} from './analysis-dashboard-periods'

type TestRecord = {
  period: AnalysisResultPeriodRecordMetadata
}

function createRecord(
  overrides: Partial<AnalysisResultPeriodRecordMetadata>,
): AnalysisResultPeriodRecordMetadata {
  return {
    scope_id: null,
    scope_level: null,
    scope_label: null,
    period_id: null,
    run_id: null,
    period_label: null,
    school_year_label: null,
    semester: null,
    assessment_period: null,
    assessment_period_label: null,
    run_status: 'completed',
    details_available: true,
    details_unavailable_reason: null,
    ...overrides,
  }
}

describe('analysis dashboard periods', () => {
  it('prepends clear options only when the broader rollup exists', () => {
    const records: TestRecord[] = [
      {
        period: createRecord({
          scope_id: 700,
          scope_level: 'academic_year',
          scope_label: 'AY 2025-2026',
          school_year_label: 'AY 2025-2026',
          period_label: 'AY 2025-2026',
        }),
      },
      {
        period: createRecord({
          scope_id: 701,
          scope_level: 'semester',
          scope_label: 'AY 2025-2026 • 1st Semester',
          school_year_label: 'AY 2025-2026',
          semester: '1st Semester',
          period_label: 'AY 2025-2026 • 1st Semester',
        }),
      },
      {
        period: createRecord({
          scope_id: 702,
          scope_level: 'period',
          school_year_label: 'AY 2025-2026',
          semester: '1st Semester',
          assessment_period: 'midterm',
          assessment_period_label: 'Midterm',
          period_id: 299,
          run_id: 900,
          period_label: 'AY 2025-2026 • 1st Semester • Midterm',
        }),
      },
      {
        period: createRecord({
          scope_id: 703,
          scope_level: 'period',
          school_year_label: 'AY 2024-2025',
          semester: '2nd Semester',
          assessment_period: 'final',
          assessment_period_label: 'Finals',
          period_id: 298,
          run_id: 899,
          period_label: 'AY 2024-2025 • 2nd Semester • Finals',
        }),
      },
    ]

    expect(buildDashboardSemesterOptions(records, 'AY 2025-2026')).toEqual([
      { value: DASHBOARD_CLEAR_SEMESTER_VALUE, label: 'All semesters' },
      { value: '1st Semester', label: '1st Semester' },
    ])
    expect(buildDashboardSemesterOptions(records, 'AY 2024-2025')).toEqual([
      { value: '2nd Semester', label: '2nd Semester' },
    ])

    expect(buildDashboardAssessmentOptions(records, 'AY 2025-2026', '1st Semester')).toEqual([
      { value: DASHBOARD_CLEAR_PERIOD_VALUE, label: 'All periods' },
      { value: 'midterm', label: 'Midterm' },
    ])
    expect(buildDashboardAssessmentOptions(records, 'AY 2024-2025', '2nd Semester')).toEqual([
      { value: 'final', label: 'Finals' },
    ])
  })

  it('maps clear-option sentinel values back to empty filters', () => {
    expect(normalizeDashboardSemesterFilterValue(DASHBOARD_CLEAR_SEMESTER_VALUE)).toBe('')
    expect(normalizeDashboardAssessmentFilterValue(DASHBOARD_CLEAR_PERIOD_VALUE)).toBe('')
    expect(normalizeDashboardSemesterFilterValue('1st Semester')).toBe('1st Semester')
    expect(normalizeDashboardAssessmentFilterValue('midterm')).toBe('midterm')
  })
})
