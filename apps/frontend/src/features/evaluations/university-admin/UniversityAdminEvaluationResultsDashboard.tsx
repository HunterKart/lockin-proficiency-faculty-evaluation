import { useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { AnalysisDepartmentOption, UniversityRecordItem } from '@/api/evaluations/analysis'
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
  dashboardDepartmentFilterContainerClassName,
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  DepartmentFilterDropdown,
  type DepartmentFilterOption,
} from '@/features/evaluations/shared/DepartmentFilterDropdown'
import {
  universityAnalysisDashboardQueryOptions,
  useUniversityAnalysisRecords,
} from '@/hooks/useEvaluationAnalysis'
import { cn } from '@/lib/utils'

type DashboardScope = 'university' | 'department'

type PeriodSelection = {
  academicYear: string
  semester: string
  period: string
}

const EMPTY_RECORDS: UniversityRecordItem[] = []
const EMPTY_DEPARTMENTS: AnalysisDepartmentOption[] = []

export default function UniversityAdminEvaluationResultsDashboard(): JSX.Element {
  const [scope, setScope] = useState<DashboardScope>('university')
  const [selectedDepartmentId, setSelectedDepartmentId] = useState('')
  const [periodMode, setPeriodMode] = useState<DashboardPeriodMode>('current_period')
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodSelection>({
    academicYear: '',
    semester: '',
    period: '',
  })

  const recordsQuery = useUniversityAnalysisRecords()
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
    ...universityAnalysisDashboardQueryOptions({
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
      departmentId:
        scope === 'department' && selectedDepartmentId ? Number(selectedDepartmentId) : undefined,
    }),
    enabled:
      (periodMode === 'current_period' || selectedRecord != null) &&
      (scope === 'university' || selectedDepartmentId.length > 0),
  })

  const departmentSelectorQuery = useQuery({
    ...universityAnalysisDashboardQueryOptions({ scope: 'university' }),
  })

  const availableDepartments =
    departmentSelectorQuery.data?.available_departments ??
    dashboardQuery.data?.available_departments ??
    EMPTY_DEPARTMENTS
  const departmentOptions = useMemo<DepartmentFilterOption[]>(
    () =>
      availableDepartments.map((department) => ({
        value: String(department.department_id),
        label: department.department_name,
        departmentHead: '',
      })),
    [availableDepartments],
  )
  const hasDepartmentOptions = departmentOptions.length > 0

  useEffect(() => {
    if (scope !== 'department') {
      return
    }

    if (departmentOptions.length === 0) {
      if (selectedDepartmentId) {
        setSelectedDepartmentId('')
      }
      return
    }

    const hasSelectedDepartment = departmentOptions.some(
      (department) => department.value === selectedDepartmentId,
    )

    if (!hasSelectedDepartment) {
      setSelectedDepartmentId(departmentOptions[0].value)
    }
  }, [departmentOptions, scope, selectedDepartmentId])

  const showFilterMismatch =
    periodMode === 'select_period' && records.length > 0 && selectedRecord == null
  const dashboardLoading = dashboardQuery.isPending || dashboardQuery.isFetching
  const recordsLoading = recordsQuery.isPending || recordsQuery.isFetching
  const departmentSelectorLoading =
    departmentSelectorQuery.isPending || departmentSelectorQuery.isFetching
  const showDepartmentScopeEmptyState =
    scope === 'department' &&
    !departmentSelectorLoading &&
    !dashboardLoading &&
    !hasDepartmentOptions
  const departmentEmptySource = showDepartmentScopeEmptyState
    ? (departmentSelectorQuery.data ?? dashboardQuery.data ?? null)
    : null
  const emptyDepartmentScopeResponse = departmentEmptySource
    ? {
        ...departmentEmptySource,
        empty_state: {
          is_empty: true,
          reason: 'no_scope_results' as const,
        },
        incomplete_result_warning: {
          has_warning: false,
          run_status: null,
        },
      }
    : null
  const response = showFilterMismatch
    ? null
    : (emptyDepartmentScopeResponse ?? dashboardQuery.data ?? null)
  const showDashboardLoading = dashboardLoading && response == null

  return (
    <AnalysisDashboard
      roleVariant={scope === 'university' ? 'university' : 'university_department'}
      introDescription="A concise overview of institutional performance, student feedback, and evaluation insights."
      response={response}
      isLoading={recordsLoading || departmentSelectorLoading || showDashboardLoading}
      isError={recordsQuery.isError || departmentSelectorQuery.isError || dashboardQuery.isError}
      error={recordsQuery.error ?? departmentSelectorQuery.error ?? dashboardQuery.error}
      showFilterMismatch={showFilterMismatch}
      emptyTitle={
        scope === 'university'
          ? 'No university dashboard results are available yet'
          : 'No department dashboard results are available yet'
      }
      errorTitle="We couldn’t load the evaluation dashboard"
      scopeControl={
        <div role="radiogroup" aria-label="Scope" className={dashboardSegmentedControlClassName}>
          {[
            { value: 'university', label: 'University' },
            { value: 'department', label: 'Department' },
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
      departmentControl={
        scope === 'department' ? (
          <DepartmentFilterDropdown
            id="university-admin-dashboard-department"
            label="Select Department"
            value={selectedDepartmentId || null}
            onValueChange={(value) => {
              if (value) {
                setSelectedDepartmentId(value)
              }
            }}
            options={departmentOptions}
            placeholder={hasDepartmentOptions ? 'Select Department' : 'No Departments Available'}
            searchPlaceholder="Search department..."
            allowClear={false}
            disabled={!hasDepartmentOptions}
            showDepartmentHead={false}
            containerClassName={dashboardDepartmentFilterContainerClassName}
            labelClassName={dashboardFilterLabelClassName}
            triggerClassName={dashboardEnabledTriggerClassName}
          />
        ) : null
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
      warningAction={
        <a
          href="?view=analysis_runs"
          className="inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium leading-6 transition-colors hover:bg-muted hover:text-foreground"
        >
          Open Analysis Runs
        </a>
      }
      dividerTestId="university-admin-insights-divider"
      neutralLegendTestId="university-admin-neutral-legend"
    />
  )
}
