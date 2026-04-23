import { describe, expect, it } from 'vitest'

import {
  facultyAnalysisDashboardQueryOptions,
  facultyAnalysisOverviewQueryOptions,
  facultyAnalysisRecordsQueryOptions,
  universityAnalysisOverviewQueryOptions,
  universityAnalysisRecordsQueryOptions,
  universityAnalysisTemplateDetailQueryOptions,
} from '@/hooks/useEvaluationAnalysis'
import {
  facultyDirectoryDetailQueryOptions,
  facultyDirectoryListQueryOptions,
} from '@/hooks/useFacultyDirectory'
import {
  reportAvailableDepartmentsQueryOptions,
  reportAvailableSourcesQueryOptions,
  reportAvailableSubjectsQueryOptions,
  reportAvailableTimeframesQueryOptions,
  reportSummaryPreviewQueryOptions,
} from '@/hooks/useEvaluationReports'

describe('evaluation query loading policy', () => {
  it('disables retries for expensive interactive analytics, reports, and directory reads', () => {
    expect(
      universityAnalysisOverviewQueryOptions({
        timeframeId: 300,
        scope: 'university',
      }).retry,
    ).toBe(false)
    expect(
      universityAnalysisTemplateDetailQueryOptions({
        timeframeId: 300,
        scope: 'university',
        evaluatorSource: 'combined',
      }).retry,
    ).toBe(false)
    expect(
      facultyAnalysisDashboardQueryOptions({
        periodId: 300,
      }).retry,
    ).toBe(false)
    expect(
      reportAvailableSubjectsQueryOptions({
        academic_year: '2024-2025',
        semester: 'second-semester',
        period: 'final',
        source: 'students',
      }).retry,
    ).toBe(false)
    expect(
      facultyDirectoryDetailQueryOptions(42, {
        timeframe_id: 300,
        evaluation_source: 'student',
      }).retry,
    ).toBe(false)
  })

  it('drops placeholder carryover for records-style refetches while preserving dashboard snapshots', () => {
    expect(facultyAnalysisRecordsQueryOptions({ search: 'final' }).placeholderData).toBeUndefined()
    expect(
      facultyAnalysisDashboardQueryOptions({
        periodId: 300,
      }).placeholderData,
    ).toBeTypeOf('function')
    expect(
      facultyAnalysisOverviewQueryOptions({
        timeframeId: 300,
      }).placeholderData,
    ).toBeUndefined()
    expect(
      universityAnalysisRecordsQueryOptions({
        schoolYearLabel: '2025-2026',
      }).placeholderData,
    ).toBeUndefined()
    expect(
      reportAvailableTimeframesQueryOptions({
        scope: 'university',
      }).placeholderData,
    ).toBeUndefined()
    expect(
      reportAvailableSourcesQueryOptions({
        scope: 'university',
        academic_year: '2025-2026',
      }).placeholderData,
    ).toBeUndefined()
    expect(
      reportAvailableDepartmentsQueryOptions({
        academic_year: '2025-2026',
      }).placeholderData,
    ).toBeUndefined()
    expect(
      reportAvailableSubjectsQueryOptions({
        academic_year: '2025-2026',
        source: 'students',
      }).placeholderData,
    ).toBeUndefined()
    expect(
      reportSummaryPreviewQueryOptions({
        scope: 'university',
        academic_year: '2025-2026',
        source: 'combined',
        subjects: [],
      }).placeholderData,
    ).toBeUndefined()
    expect(facultyDirectoryListQueryOptions({ page: 2 }).placeholderData).toBeUndefined()
  })
})
