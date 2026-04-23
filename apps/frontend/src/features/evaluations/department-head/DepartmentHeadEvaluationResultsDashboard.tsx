import { useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { DepartmentRecordItem } from '@/api/evaluations/analysis'
import { Button } from '@/components/ui/button'
import {
  AnalysisDashboard,
  type DashboardPeriodMode,
} from '@/features/evaluations/shared/AnalysisDashboard'
import {
  buildDashboardAcademicYearOptionsFromFilters,
  buildDashboardAssessmentOptionsFromFilters,
  buildDashboardSemesterOptionsFromFilters,
  resolveDashboardPeriodRecord,
} from '@/features/evaluations/shared/analysis-dashboard-periods'
import {
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  departmentAnalysisDashboardQueryOptions,
  useDepartmentAnalysisRecords,
} from '@/hooks/useEvaluationAnalysis'
import { cn } from '@/lib/utils'

type DashboardScope = 'department' | 'self'

type PeriodSelection = {
  academicYear: string
  semester: string
  period: string
}

const EMPTY_RECORDS: DepartmentRecordItem[] = []

export default function DepartmentHeadEvaluationResultsDashboard(): JSX.Element {
  const [scope, setScope] = useState<DashboardScope>('department')
  const [periodMode, setPeriodMode] = useState<DashboardPeriodMode>('current_period')
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodSelection>({
    academicYear: '',
    semester: '',
    period: '',
  })

  const recordsQuery = useDepartmentAnalysisRecords()
  const records = useMemo(
    () =>
      (recordsQuery.data?.records ?? EMPTY_RECORDS).filter(
        (record) => record.period.period_id != null,
      ),
    [recordsQuery.data?.records],
  )
  const recordsFilters = recordsQuery.data?.filters
  const currentRecord = records[0] ?? null

  const academicYearOptions = useMemo(
    () => buildDashboardAcademicYearOptionsFromFilters(recordsFilters),
    [recordsFilters],
  )
  const semesterOptions = useMemo(
    () => buildDashboardSemesterOptionsFromFilters(recordsFilters),
    [recordsFilters],
  )
  const periodOptions = useMemo(
    () => buildDashboardAssessmentOptionsFromFilters(recordsFilters),
    [recordsFilters],
  )

  const selectedRecord = useMemo(
    () =>
      resolveDashboardPeriodRecord(
        records,
        selectedPeriod.academicYear,
        selectedPeriod.semester,
        selectedPeriod.period,
      ),
    [records, selectedPeriod.academicYear, selectedPeriod.period, selectedPeriod.semester],
  )

  const dashboardQuery = useQuery({
    ...departmentAnalysisDashboardQueryOptions({
      periodId:
        periodMode === 'select_period'
          ? (selectedRecord?.period.period_id ?? undefined)
          : undefined,
      sourceKind:
        periodMode === 'select_period'
          ? (selectedRecord?.period.source_kind ?? undefined)
          : undefined,
      schoolYearLabel:
        periodMode === 'select_period'
          ? (selectedRecord?.period.school_year_label ?? undefined)
          : undefined,
      semester:
        periodMode === 'select_period' ? (selectedRecord?.period.semester ?? undefined) : undefined,
      assessmentPeriod:
        periodMode === 'select_period'
          ? ((selectedRecord?.period.assessment_period as 'midterm' | 'final' | null) ?? undefined)
          : undefined,
      scope,
    }),
    enabled: periodMode === 'current_period' || selectedRecord != null,
  })

  const showFilterMismatch =
    periodMode === 'select_period' && records.length > 0 && selectedRecord == null
  const dashboardLoading = dashboardQuery.isPending || dashboardQuery.isFetching
  const recordsLoading = recordsQuery.isPending || recordsQuery.isFetching
  const response = showFilterMismatch ? null : (dashboardQuery.data ?? null)
  const showDashboardLoading = dashboardLoading && response == null

  return (
    <AnalysisDashboard
      roleVariant={scope === 'department' ? 'department_scope' : 'department_self'}
      introDescription="A concise overview of instructional performance, student feedback, and evaluation insights."
      response={response}
      isLoading={recordsLoading || showDashboardLoading}
      isError={recordsQuery.isError || dashboardQuery.isError}
      error={recordsQuery.error ?? dashboardQuery.error}
      showFilterMismatch={showFilterMismatch}
      emptyTitle={
        scope === 'department'
          ? 'No department dashboard results are available yet'
          : 'No dashboard results are available for this scope'
      }
      errorTitle="We couldn’t load these evaluation dashboard results"
      scopeControl={
        <div role="radiogroup" aria-label="Scope" className={dashboardSegmentedControlClassName}>
          {[
            { value: 'department', label: 'Department' },
            { value: 'self', label: 'Self' },
          ].map((option) => {
            const isActive = scope === option.value

            return (
              <Button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={isActive}
                variant="ghost"
                size="md"
                onClick={() => setScope(option.value as DashboardScope)}
                className={cn(
                  dashboardSegmentedControlButtonClassName,
                  isActive
                    ? 'bg-primary text-primary-foreground hover:bg-primary/95'
                    : 'text-muted-foreground hover:bg-background/85 hover:text-foreground',
                )}
              >
                {option.label}
              </Button>
            )
          })}
        </div>
      }
      periodControls={{
        mode: periodMode,
        onModeChange: setPeriodMode,
        academicYearValue:
          periodMode === 'current_period'
            ? (currentRecord?.period.school_year_label ?? '')
            : selectedPeriod.academicYear,
        academicYearOptions,
        onAcademicYearChange: (value) =>
          setSelectedPeriod({
            academicYear: value,
            semester: '',
            period: '',
          }),
        semesterValue:
          periodMode === 'current_period'
            ? (currentRecord?.period.semester ?? '')
            : selectedPeriod.semester,
        semesterOptions,
        onSemesterChange: (value) =>
          setSelectedPeriod((current) => ({
            ...current,
            semester: value,
            period: '',
          })),
        periodValue:
          periodMode === 'current_period'
            ? (currentRecord?.period.assessment_period ?? '')
            : selectedPeriod.period,
        periodOptions,
        onPeriodChange: (value) =>
          setSelectedPeriod((current) => ({
            ...current,
            period: value,
          })),
      }}
      dividerTestId="department-head-insights-divider"
      neutralLegendTestId="department-head-neutral-legend"
    />
  )
}
