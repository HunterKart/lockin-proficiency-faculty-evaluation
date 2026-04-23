import { useDeferredValue, useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Eye, RotateCcw, Search } from 'lucide-react'

import { fetchCurrentUserProfile } from '@/api/auth'
import type {
  AnalysisDepartmentOption,
  AnalysisResultPeriodRecordMetadata,
  AnalysisResultUiEvaluatorSource,
  AnalysisTextResponseItem,
  AnalysisResultUniversityScope,
  UniversityRecordItem,
} from '@/api/evaluations/analysis'
import { getUniversityAnalysisOpenEndedResponses } from '@/api/evaluations/analysis'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SelectField } from '@/components/ui/select-field'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  AnalysisLoadingState,
  AnalysisSurfaceState,
} from '@/features/evaluations/shared/AnalysisSurfaceState'
import {
  ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS,
  toAnalysisApiEvaluatorSource,
} from '@/features/evaluations/shared/analysis-contract'
import {
  DepartmentFilterDropdown,
  type DepartmentFilterOption,
} from '@/features/evaluations/shared/DepartmentFilterDropdown'
import {
  ResultsComparisonCard,
  ResultsCriteriaBreakdownCard,
  ResultsFeedbackBucketsCard,
  ResultsLegendCard,
  ResultsMetricCards,
  ResultsReportControls,
  ResultsReportHeader,
  ResultsRespondentsMeta,
  ResultsSegmentedControl,
  ResultsTemplateSections,
  ResultsTemplateSummaryFooter,
  ResultsWarningBanner,
} from '@/features/evaluations/shared/evaluation-results-components'
import {
  redirectToReportCenter,
  toReportCenterAcademicYear,
  toReportCenterEvaluationSource,
  toReportCenterPeriod,
  toReportCenterSemester,
} from '@/features/evaluations/shared/report-center-prefill'
import {
  createDefaultResultsFeedbackPages,
  formatNormalizedResultsScore,
  formatResultsOverviewTerm,
  formatResultsPeriodTerm,
  type ResultsFeedbackTabValue,
} from '@/features/evaluations/shared/evaluation-results-utils'
import {
  dashboardAcademicYearFilterContainerClassName,
  dashboardControlBarContainerClassName,
  dashboardControlBarLeftGroupClassName,
  dashboardControlBarRightGroupClassName,
  dashboardDepartmentFilterContainerClassName,
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardPeriodFilterContainerClassName,
  dashboardSemesterFilterContainerClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  universityAnalysisOverviewQueryOptions,
  universityAnalysisTemplateDetailQueryOptions,
  useUniversityAnalysisRecords,
} from '@/hooks/useEvaluationAnalysis'

type ViewMode = 'list' | 'summary' | 'report'
type ScopeValue = Extract<AnalysisResultUniversityScope, 'university' | 'department'>

type Screen1State = {
  search: string
  academicYear: string
  semester: string
  assessmentPeriod: string
  page: number
  pageSize: number
}

type SelectionState = {
  scope: ScopeValue
  departmentId: string | null
}

type SummaryState = {
  feedbackTab: ResultsFeedbackTabValue
  feedbackPages: ReturnType<typeof createDefaultResultsFeedbackPages>
}

type ReportState = {
  evaluatorSource: AnalysisResultUiEvaluatorSource
  sectionPage: number
}

const DEFAULT_PAGE_SIZE = 5
const EMPTY_RECORDS: UniversityRecordItem[] = []
const EMPTY_DEPARTMENTS: AnalysisDepartmentOption[] = []
const WARNING_ACTION_CLASS_NAME =
  'inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium leading-6 transition-colors hover:bg-muted hover:text-foreground'

function createDefaultSelectionState(): SelectionState {
  return {
    scope: 'university',
    departmentId: null,
  }
}

function createDefaultSummaryState(): SummaryState {
  return {
    feedbackTab: 'all',
    feedbackPages: createDefaultResultsFeedbackPages(),
  }
}

function createDefaultReportState({
  scope = 'university',
  evaluatorSource = 'combined',
}: {
  scope?: ScopeValue
  evaluatorSource?: AnalysisResultUiEvaluatorSource
} = {}): ReportState {
  return {
    evaluatorSource: scope === 'department' ? evaluatorSource : 'combined',
    sectionPage: 0,
  }
}

function availableUniversityReportSources(
  scope: ScopeValue,
  availableSources: ReadonlyArray<'combined' | 'student' | 'department_head'>,
): AnalysisResultUiEvaluatorSource[] {
  if (scope === 'university') {
    return ['combined']
  }

  return availableSources.map((source) => {
    if (source === 'student') {
      return 'students'
    }
    if (source === 'department_head') {
      return 'dept_head'
    }
    return 'combined'
  })
}

function combineOverallFeedbackBuckets(
  {
    positive,
    neutral,
    negative,
  }: {
    positive: AnalysisTextResponseItem[]
    neutral: AnalysisTextResponseItem[]
    negative: AnalysisTextResponseItem[]
  },
  remarks: AnalysisTextResponseItem[],
): {
  positive: AnalysisTextResponseItem[]
  neutral: AnalysisTextResponseItem[]
  negative: AnalysisTextResponseItem[]
} {
  return {
    positive: [...positive, ...remarks.filter((remark) => remark.sentiment_label === 'positive')],
    neutral: [...neutral, ...remarks.filter((remark) => remark.sentiment_label === 'neutral')],
    negative: [...negative, ...remarks.filter((remark) => remark.sentiment_label === 'negative')],
  }
}

function toSelectedResultQuery(period: AnalysisResultPeriodRecordMetadata | null): {
  timeframeId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
} | null {
  if (period == null) {
    return null
  }

  const assessmentPeriod =
    period.assessment_period === 'midterm' || period.assessment_period === 'final'
      ? period.assessment_period
      : undefined

  return {
    timeframeId: period.timeframe_id ?? undefined,
    sourceKind: period.source_kind ?? undefined,
    schoolYearLabel: period.school_year_label ?? undefined,
    semester: period.semester ?? undefined,
    assessmentPeriod,
  }
}

export default function UniversityAdminEvaluationInsightsPage(): JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [reportLegendExpanded, setReportLegendExpanded] = useState(true)
  const [selectedPeriod, setSelectedPeriod] = useState<AnalysisResultPeriodRecordMetadata | null>(
    null,
  )
  const [screen1State, setScreen1State] = useState<Screen1State>({
    search: '',
    academicYear: '',
    semester: '',
    assessmentPeriod: '',
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
  })
  const [selectionState, setSelectionState] = useState<SelectionState>(
    createDefaultSelectionState(),
  )
  const [summaryState, setSummaryState] = useState<SummaryState>(createDefaultSummaryState())
  const [reportState, setReportState] = useState<ReportState>(createDefaultReportState())

  const deferredSearch = useDeferredValue(screen1State.search.trim().toLowerCase())
  const hasActiveScreen1Filters =
    screen1State.search.trim().length > 0 ||
    screen1State.academicYear.length > 0 ||
    screen1State.semester.length > 0 ||
    screen1State.assessmentPeriod.length > 0

  const recordsQuery = useUniversityAnalysisRecords({
    page: screen1State.page,
    pageSize: screen1State.pageSize,
    search: deferredSearch || undefined,
    schoolYearLabel: screen1State.academicYear || undefined,
    semester: screen1State.semester || undefined,
    assessmentPeriod:
      screen1State.assessmentPeriod === 'midterm' || screen1State.assessmentPeriod === 'final'
        ? screen1State.assessmentPeriod
        : undefined,
  })
  const records = recordsQuery.data?.records ?? EMPTY_RECORDS
  const selectedRecord = useMemo(
    () =>
      selectedPeriod == null
        ? null
        : (records.find(
            (record) =>
              record.period.timeframe_id === selectedPeriod.timeframe_id &&
              record.period.source_kind === selectedPeriod.source_kind &&
              record.period.school_year_label === selectedPeriod.school_year_label &&
              record.period.semester === selectedPeriod.semester &&
              record.period.assessment_period === selectedPeriod.assessment_period,
          ) ?? null),
    [records, selectedPeriod],
  )
  const selectedResultQuery = useMemo(() => toSelectedResultQuery(selectedPeriod), [selectedPeriod])

  const academicYearOptions = useMemo(
    () =>
      (recordsQuery.data?.filters?.school_year_labels ?? []).map((label) => ({
        value: label,
        label,
      })),
    [recordsQuery.data?.filters?.school_year_labels],
  )
  const semesterOptions = useMemo(
    () =>
      (recordsQuery.data?.filters?.semesters ?? []).map((label) => ({
        value: label,
        label,
      })),
    [recordsQuery.data?.filters?.semesters],
  )
  const assessmentOptions = useMemo(
    () =>
      (recordsQuery.data?.filters?.assessment_periods ?? []).map((value) => ({
        value,
        label: value === 'midterm' ? 'Midterm' : 'Final',
      })),
    [recordsQuery.data?.filters?.assessment_periods],
  )

  useEffect(() => {
    setScreen1State((current) => ({
      ...current,
      page: 1,
    }))
  }, [
    deferredSearch,
    screen1State.academicYear,
    screen1State.semester,
    screen1State.assessmentPeriod,
    screen1State.pageSize,
  ])

  const pagination: TablePaginationState = {
    page: recordsQuery.data?.pagination?.page ?? screen1State.page,
    pageSize: recordsQuery.data?.pagination?.page_size ?? screen1State.pageSize,
    totalItems: recordsQuery.data?.pagination?.total_items ?? 0,
    totalPages: recordsQuery.data?.pagination?.total_pages ?? 0,
  }
  const paginatedRecords = records
  const recordsLoading = recordsQuery.isPending || recordsQuery.isFetching

  const selectorQuery = useQuery({
    ...universityAnalysisOverviewQueryOptions({
      ...(selectedResultQuery ?? {}),
      scope: 'university',
    }),
    enabled: selectedResultQuery != null && (viewMode === 'summary' || viewMode === 'report'),
  })

  const summaryQueryEnabled =
    viewMode === 'summary' &&
    selectedResultQuery != null &&
    (selectionState.scope === 'university' || selectionState.departmentId != null)
  const summaryQuery = useQuery({
    ...universityAnalysisOverviewQueryOptions({
      ...(selectedResultQuery ?? {}),
      scope: selectionState.scope,
      departmentId:
        selectionState.scope === 'department' && selectionState.departmentId
          ? Number(selectionState.departmentId)
          : undefined,
    }),
    enabled: summaryQueryEnabled,
  })

  const reportQueryEnabled =
    viewMode === 'report' &&
    selectedResultQuery != null &&
    (selectionState.scope === 'university' || selectionState.departmentId != null)
  const reportQuery = useQuery({
    ...universityAnalysisTemplateDetailQueryOptions({
      ...(selectedResultQuery ?? {}),
      scope: selectionState.scope,
      departmentId:
        selectionState.scope === 'department' && selectionState.departmentId
          ? Number(selectionState.departmentId)
          : undefined,
      evaluatorSource: toAnalysisApiEvaluatorSource(reportState.evaluatorSource),
    }),
    enabled: reportQueryEnabled,
  })

  const profileQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: fetchCurrentUserProfile,
    enabled: viewMode === 'report',
  })
  const selectorLoading =
    (viewMode === 'summary' || viewMode === 'report') &&
    (selectorQuery.isPending || selectorQuery.isFetching)
  const summaryLoading = summaryQueryEnabled && (summaryQuery.isPending || summaryQuery.isFetching)
  const reportLoading = reportQueryEnabled && (reportQuery.isPending || reportQuery.isFetching)
  const profileLoading =
    viewMode === 'report' && (profileQuery.isPending || profileQuery.isFetching)

  const availableDepartments = selectorQuery.data?.available_departments ?? EMPTY_DEPARTMENTS
  const departmentOptions = useMemo<DepartmentFilterOption[]>(
    () =>
      availableDepartments.map((department) => ({
        value: String(department.department_id),
        label: department.department_name,
        departmentHead: '',
      })),
    [availableDepartments],
  )

  useEffect(() => {
    if (selectorLoading && !selectorQuery.data) {
      return
    }
    const validDepartmentIds = new Set(
      availableDepartments.map((department) => String(department.department_id)),
    )
    if (selectionState.departmentId && !validDepartmentIds.has(selectionState.departmentId)) {
      setSelectionState((current) => ({
        ...current,
        departmentId: null,
      }))
    }
  }, [availableDepartments, selectionState.departmentId, selectorLoading, selectorQuery.data])

  useEffect(() => {
    const validValues = new Set(
      availableUniversityReportSources(
        selectionState.scope,
        reportQuery.data?.evaluator_source.available ?? [],
      ),
    )
    if (validValues.size > 0 && !validValues.has(reportState.evaluatorSource)) {
      setReportState((current) => ({
        ...current,
        evaluatorSource: Array.from(validValues)[0] as AnalysisResultUiEvaluatorSource,
      }))
    }
  }, [
    selectionState.scope,
    reportQuery.data?.evaluator_source.available,
    reportState.evaluatorSource,
  ])

  const selectedDepartment = useMemo(
    () =>
      availableDepartments.find(
        (department) => String(department.department_id) === selectionState.departmentId,
      ) ?? null,
    [availableDepartments, selectionState.departmentId],
  )

  function openRecord(record: UniversityRecordItem): void {
    setSelectedPeriod(record.period)
    setSelectionState(createDefaultSelectionState())
    setSummaryState(createDefaultSummaryState())
    setReportState(createDefaultReportState())
    setViewMode('summary')
  }

  function resetScreen1Filters(): void {
    setScreen1State((current) => ({
      ...current,
      search: '',
      academicYear: '',
      semester: '',
      assessmentPeriod: '',
      page: 1,
    }))
  }

  function handleGenerateReport(): void {
    const activeResponse = reportQuery.data ?? null
    if (activeResponse?.empty_state.is_empty) {
      return
    }

    const activePeriod = activeResponse?.period ?? selectedPeriod ?? null
    if (!activePeriod) {
      return
    }

    redirectToReportCenter({
      reportType: 'summary',
      scope: selectionState.scope,
      academicYear: toReportCenterAcademicYear(activePeriod.school_year_label ?? ''),
      semester: toReportCenterSemester(activePeriod.semester ?? ''),
      period: toReportCenterPeriod(activePeriod.assessment_period ?? ''),
      evaluationSource: toReportCenterEvaluationSource(reportState.evaluatorSource),
      departmentId:
        selectionState.scope === 'department' && selectionState.departmentId
          ? selectionState.departmentId
          : undefined,
      departmentName:
        selectionState.scope === 'department'
          ? (selectedDepartment?.department_name ?? undefined)
          : undefined,
      origin: 'evaluation_result',
    })
  }

  function renderListView(): JSX.Element {
    return (
      <section className="space-y-6">
        <PageSectionIntro
          eyebrow="Evaluation Analytics"
          title="Evaluation Results"
          description="Browse university evaluation periods and open the approved summary and template-detail flow for each one."
        />

        <section className={dashboardControlBarContainerClassName}>
          <FiltersToolbar
            className="border-none bg-transparent p-0 shadow-none"
            searchClassName={dashboardControlBarLeftGroupClassName}
            filtersClassName={dashboardControlBarRightGroupClassName}
            search={
              <div className="relative w-full min-[1280px]:w-[22rem]">
                <label htmlFor="university-admin-evaluation-results-search" className="sr-only">
                  Search evaluation results
                </label>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="university-admin-evaluation-results-search"
                  value={screen1State.search}
                  onChange={(event) =>
                    setScreen1State((current) => ({
                      ...current,
                      search: event.target.value,
                    }))
                  }
                  placeholder="Search Evaluation Results..."
                  className="h-11 rounded-xl pl-10"
                />
              </div>
            }
            filters={
              <>
                <SelectField
                  id="university-admin-evaluation-results-academic-year"
                  label="Academic Year"
                  value={screen1State.academicYear}
                  onValueChange={(value) =>
                    setScreen1State((current) => ({
                      ...current,
                      academicYear: value,
                      semester: '',
                      assessmentPeriod: '',
                    }))
                  }
                  options={academicYearOptions}
                  placeholder="Academic Year"
                  containerClassName={dashboardAcademicYearFilterContainerClassName}
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                />
                <SelectField
                  id="university-admin-evaluation-results-semester"
                  label="Semester"
                  value={screen1State.semester}
                  onValueChange={(value) =>
                    setScreen1State((current) => ({
                      ...current,
                      semester: value,
                      assessmentPeriod: '',
                    }))
                  }
                  options={semesterOptions}
                  placeholder="Semester"
                  containerClassName={dashboardSemesterFilterContainerClassName}
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                />
                <SelectField
                  id="university-admin-evaluation-results-assessment-period"
                  label="Assessment Period"
                  value={screen1State.assessmentPeriod}
                  onValueChange={(value) =>
                    setScreen1State((current) => ({
                      ...current,
                      assessmentPeriod: value,
                    }))
                  }
                  options={assessmentOptions}
                  placeholder="Assessment Period"
                  containerClassName={dashboardPeriodFilterContainerClassName}
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={resetScreen1Filters}
                      disabled={!hasActiveScreen1Filters}
                      aria-label="Reset filters"
                      className="h-11 w-11 shrink-0"
                    >
                      <RotateCcw className="size-4" aria-hidden />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6}>
                    Reset filters
                  </TooltipContent>
                </Tooltip>
              </>
            }
          />
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          <div className="overflow-x-auto">
            <Table className="min-w-[760px]" aria-label="University evaluation results records">
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-5 py-4 text-primary">Academic Year</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Semester</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Assessment Period</TableHead>
                  <TableHead className="px-5 py-4 text-primary">
                    Overall University Rating
                  </TableHead>
                  <TableHead className="px-5 py-4 text-right text-primary">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recordsLoading ? (
                  <PageTableMessageRow colSpan={5} pageSize={pagination.pageSize}>
                    <AnalysisLoadingState label="Loading university evaluation result records." />
                  </PageTableMessageRow>
                ) : recordsQuery.isError ? (
                  <PageTableMessageRow colSpan={5} pageSize={pagination.pageSize}>
                    <AnalysisSurfaceState
                      title="We couldn’t load the university evaluation results"
                      description="Try again after confirming the records contract is reachable."
                      tone="error"
                    />
                  </PageTableMessageRow>
                ) : paginatedRecords.length === 0 ? (
                  <PageTableMessageRow colSpan={5} pageSize={pagination.pageSize}>
                    <div className="text-center text-sm text-muted-foreground">
                      {records.length === 0
                        ? 'No university evaluation result records are available yet.'
                        : 'No evaluation result records matched the current search and filters.'}
                    </div>
                  </PageTableMessageRow>
                ) : (
                  <>
                    {paginatedRecords.map((record) => (
                      <TableRow
                        key={record.period.timeframe_id ?? record.period.run_id}
                        className="h-[4.9rem]"
                      >
                        <TableCell className="px-5 py-4 font-medium text-foreground">
                          {record.period.school_year_label ?? '—'}
                        </TableCell>
                        <TableCell className="px-5 py-4">{record.period.semester ?? '—'}</TableCell>
                        <TableCell className="px-5 py-4">
                          {record.period.assessment_period_label ?? '—'}
                        </TableCell>
                        <TableCell className="px-5 py-4 text-base font-semibold text-foreground">
                          {formatNormalizedResultsScore(record.overall_score)}
                        </TableCell>
                        <TableCell className="px-5 py-4 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="View Evaluation Results"
                            aria-label={`View details for ${formatResultsPeriodTerm(record.period)}`}
                            onClick={() => openRecord(record)}
                            className="rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
                          >
                            <Eye className="size-5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {PageTableFillerRows({
                      colSpan: 5,
                      rowCount: paginatedRecords.length,
                      pageSize: pagination.pageSize,
                    })}
                  </>
                )}
              </TableBody>
            </Table>
          </div>

          {shouldRenderTablePagination(pagination) ? (
            <div className="border-t border-border px-5 py-4">
              <TablePagination
                pagination={pagination}
                onPageChange={(page) =>
                  setScreen1State((current) => ({
                    ...current,
                    page,
                  }))
                }
                onPageSizeChange={(pageSize) =>
                  setScreen1State((current) => ({
                    ...current,
                    pageSize,
                  }))
                }
                disabled={pagination.totalItems === 0}
                isUpdating={screen1State.search.trim().toLowerCase() !== deferredSearch}
                updatingLabel="Refreshing results"
              />
            </div>
          ) : null}
        </section>
      </section>
    )
  }

  function renderSummaryView(): JSX.Element {
    const response = summaryLoading
      ? null
      : summaryQueryEnabled
        ? (summaryQuery.data ?? null)
        : null
    const departmentSelectionNeeded =
      selectionState.scope === 'department' && selectionState.departmentId == null
    const departmentScopeFeedback = response
      ? combineOverallFeedbackBuckets(
          response.collections.student_feedback,
          response.collections.department_head_remarks,
        )
      : null

    return (
      <div className="mx-auto max-w-[1440px] space-y-6 pb-8">
        <section className="space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setViewMode('list')}
                aria-label="Back to Evaluation Results"
                className="size-12 rounded-full border-primary/20 bg-card text-primary shadow-sm hover:bg-primary/5"
              >
                <ArrowLeft className="size-5" />
              </Button>
              <div className="space-y-1.5">
                <p className="text-sm font-semibold tracking-[0.12em] text-primary uppercase">
                  Evaluation Details
                </p>
                <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-[2.1rem]">
                  Evaluation Summary
                </h2>
              </div>
            </div>

            <Button
              type="button"
              size="lg"
              onClick={() => {
                setReportState(
                  createDefaultReportState({
                    scope: selectionState.scope,
                    evaluatorSource: 'combined',
                  }),
                )
                setViewMode('report')
              }}
              disabled={selectedPeriod == null}
              className="h-11 rounded-xl px-5 self-start lg:self-center"
            >
              View Detailed Results
            </Button>
          </div>

          <section className="rounded-[1.25rem] border border-border bg-background/80 px-4 py-4 shadow-sm sm:px-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <ResultsSegmentedControl
                label="Evaluation Scope"
                value={selectionState.scope}
                options={[
                  { value: 'university', label: 'University' },
                  { value: 'department', label: 'Department' },
                ]}
                onChange={(scope) => {
                  setSelectionState((current) => ({
                    ...current,
                    scope,
                  }))
                  setSummaryState((current) => ({
                    ...current,
                    feedbackTab: 'all',
                    feedbackPages: createDefaultResultsFeedbackPages(),
                  }))
                }}
              />

              {selectionState.scope === 'department' ? (
                <DepartmentFilterDropdown
                  id="university-admin-evaluation-results-summary-department"
                  label="Select Department"
                  value={selectionState.departmentId}
                  onValueChange={(departmentId) => {
                    setSelectionState((current) => ({
                      ...current,
                      departmentId,
                    }))
                    setSummaryState((current) => ({
                      ...current,
                      feedbackTab: 'all',
                      feedbackPages: createDefaultResultsFeedbackPages(),
                    }))
                  }}
                  options={departmentOptions}
                  placeholder={
                    departmentOptions.length > 0 ? 'Select Department' : 'No Departments Available'
                  }
                  searchPlaceholder="Search department..."
                  allowClear
                  disabled={selectorLoading || departmentOptions.length === 0}
                  showDepartmentHead={false}
                  containerClassName={dashboardDepartmentFilterContainerClassName}
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                />
              ) : null}
            </div>
          </section>
        </section>

        {departmentSelectionNeeded ? (
          selectorLoading && !selectorQuery.data ? (
            <AnalysisLoadingState label="Loading the departments available for this period." />
          ) : selectorQuery.error && departmentOptions.length === 0 ? (
            <AnalysisSurfaceState
              title="We couldn’t load the department options"
              description="Try again after confirming the overview contract is reachable."
              tone="error"
            />
          ) : departmentOptions.length === 0 ? (
            <AnalysisSurfaceState
              title="No departments are available for this period"
              description="The selected university period does not expose any department-scoped analysis results yet."
            />
          ) : (
            <AnalysisSurfaceState
              title="Select a department to continue"
              description="Choose a department to load the department-level evaluation summary for this period."
            />
          )
        ) : summaryLoading ? (
          <AnalysisLoadingState label="Loading the university evaluation overview for the selected period." />
        ) : null}

        {summaryQuery.error ? (
          <AnalysisSurfaceState
            title="We couldn’t load the evaluation overview"
            description="Try again after confirming the overview contract is reachable."
            tone="error"
          />
        ) : null}

        {response?.incomplete_result_warning.has_warning ? (
          <ResultsWarningBanner
            description="At least one analysis batch failed for this period, so the summary cards and qualitative collections may be incomplete until the pipeline is rerun."
            action={
              <a href="?view=analysis_runs" className={WARNING_ACTION_CLASS_NAME}>
                Open Analysis Runs
              </a>
            }
          />
        ) : null}

        {response?.empty_state.is_empty ? (
          <AnalysisSurfaceState
            title={
              selectionState.scope === 'university'
                ? 'No university evaluation overview is available yet'
                : 'No department evaluation overview is available yet'
            }
            description={
              selectionState.scope === 'university'
                ? 'This period does not have a materialized university overview yet.'
                : 'This period does not have a materialized overview for the selected department.'
            }
          />
        ) : null}

        {response && !response.empty_state.is_empty ? (
          <>
            <ResultsMetricCards
              schoolYearLabel={response.period.school_year_label ?? '—'}
              semesterLabel={response.period.semester}
              assessmentPeriodLabel={response.period.assessment_period}
              respondentsCount={response.summary.respondents_count}
              overallScore={response.summary.overall_score}
            />

            {selectionState.scope === 'university' ? (
              <>
                <ResultsComparisonCard
                  title={response.collections.comparison_chart.title || 'Major Department Scores'}
                  comparison={response.collections.comparison_chart}
                  fullWidth
                  chartScrollable
                />

                <ResultsCriteriaBreakdownCard breakdown={response.collections.criteria_breakdown} />

                <ResultsFeedbackBucketsCard
                  title="University Feedback"
                  subtitle="Student and department-head feedback is grouped into shared sentiment tabs and rendered from the original submitted text."
                  buckets={response.collections.feedback}
                  activeTab={summaryState.feedbackTab}
                  onTabChange={(feedbackTab) =>
                    setSummaryState((current) => ({
                      ...current,
                      feedbackTab,
                    }))
                  }
                  pages={summaryState.feedbackPages}
                  onPageChange={(tone, nextPage) =>
                    setSummaryState((current) => ({
                      ...current,
                      feedbackPages: {
                        ...current.feedbackPages,
                        [tone]: nextPage,
                      },
                    }))
                  }
                  emptyMessage="No university-wide feedback is available for this period yet."
                  showEvaluatorRole
                />
              </>
            ) : (
              <>
                <ResultsComparisonCard
                  title={
                    response.collections.comparison_chart.title ||
                    'Department vs University Average'
                  }
                  comparison={response.collections.comparison_chart}
                />

                <ResultsCriteriaBreakdownCard breakdown={response.collections.criteria_breakdown} />

                <ResultsFeedbackBucketsCard
                  title="Overall Feedback"
                  subtitle="Student feedback and department-head remarks are combined into one department-level sentiment view."
                  buckets={
                    departmentScopeFeedback ?? {
                      positive: [],
                      neutral: [],
                      negative: [],
                    }
                  }
                  activeTab={summaryState.feedbackTab}
                  onTabChange={(feedbackTab) =>
                    setSummaryState((current) => ({
                      ...current,
                      feedbackTab,
                    }))
                  }
                  pages={summaryState.feedbackPages}
                  onPageChange={(tone, nextPage) =>
                    setSummaryState((current) => ({
                      ...current,
                      feedbackPages: {
                        ...current.feedbackPages,
                        [tone]: nextPage,
                      },
                    }))
                  }
                  emptyMessage="No combined feedback is available for this department yet."
                  showEvaluatorRole
                />
              </>
            )}
          </>
        ) : null}
      </div>
    )
  }

  function renderReportView(): JSX.Element {
    const response = reportLoading ? null : reportQueryEnabled ? (reportQuery.data ?? null) : null
    const universityName = profileQuery.data?.university_name?.trim() || 'University'
    const termLine = response
      ? formatResultsOverviewTerm(response.period)
      : selectedRecord
        ? formatResultsPeriodTerm(selectedRecord.period)
        : 'Loading period...'
    const departmentSelectionNeeded =
      selectionState.scope === 'department' && selectionState.departmentId == null
    const identityLabel = selectionState.scope === 'department' ? 'Department' : 'University'
    const identityValue =
      selectionState.scope === 'department'
        ? (selectedDepartment?.department_name ?? 'Select Department')
        : 'University-wide Evaluation Results'
    const availableSources = availableUniversityReportSources(
      selectionState.scope,
      reportQuery.data?.evaluator_source.available ?? [],
    )
    const evaluatorSourceOptions = ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS.filter((option) => {
      return availableSources.includes(option.value)
    })
    const showReportLoading = profileLoading || reportLoading
    const showReportError = reportQueryEnabled && reportQuery.error != null
    const canGenerateReport =
      response != null &&
      selectedPeriod != null &&
      !response.empty_state.is_empty &&
      !showReportLoading &&
      !showReportError &&
      profileQuery.error == null &&
      !departmentSelectionNeeded

    return (
      <div className="mx-auto max-w-[1440px] pb-8">
        <section className="mx-auto max-w-[1220px] rounded-[1.75rem] border border-border bg-card px-4 py-6 shadow-sm sm:px-8 sm:py-8">
          <ResultsReportHeader
            universityName={universityName}
            termLine={termLine}
            backButtonLabel="Back to Evaluation Summary"
            onBack={() => setViewMode('summary')}
            identityLabel={identityLabel}
            identityValue={identityValue}
            action={<ResultsRespondentsMeta count={response?.summary.respondents_count ?? 0} />}
          />

          {showReportLoading ? (
            <div className="mt-8">
              <AnalysisLoadingState label="Loading the template-based evaluation report." />
            </div>
          ) : null}

          {showReportError ? (
            <div className="mt-8">
              <AnalysisSurfaceState
                title="We couldn’t load the evaluation report"
                description="Try again after confirming the template-detail contract is reachable."
                tone="error"
              />
            </div>
          ) : null}

          {response?.incomplete_result_warning.has_warning ? (
            <div className="mt-8">
              <ResultsWarningBanner
                description="This template report is backed by the same incomplete analysis run shown on the summary screen, so qualitative detail may still be partial."
                action={
                  <a href="?view=analysis_runs" className={WARNING_ACTION_CLASS_NAME}>
                    Open Analysis Runs
                  </a>
                }
              />
            </div>
          ) : null}

          {response?.empty_state.is_empty ? (
            <div className="mt-8">
              <AnalysisSurfaceState
                title={
                  selectionState.scope === 'university'
                    ? 'No template-based university report is available yet'
                    : 'No template-based department report is available yet'
                }
                description={
                  selectionState.scope === 'university'
                    ? 'This period does not have a materialized university template-detail report yet.'
                    : 'This period does not have a materialized template-detail report for the selected department.'
                }
              />
            </div>
          ) : null}

          {!profileQuery.isPending ? (
            <>
              <ResultsReportControls>
                <SelectField
                  id="university-admin-evaluation-report-source"
                  label="Evaluation Source"
                  value={reportState.evaluatorSource}
                  onValueChange={(value) =>
                    setReportState((current) => ({
                      ...current,
                      evaluatorSource: value as AnalysisResultUiEvaluatorSource,
                      sectionPage: 0,
                    }))
                  }
                  options={evaluatorSourceOptions}
                  placeholder="Select Evaluation Source"
                  containerClassName="w-full sm:w-[15rem]"
                  triggerClassName={dashboardEnabledTriggerClassName}
                  disabled={selectionState.scope === 'university'}
                />

                <ResultsSegmentedControl
                  label="Evaluation Scope"
                  value={selectionState.scope}
                  options={[
                    { value: 'university', label: 'University' },
                    { value: 'department', label: 'Department' },
                  ]}
                  onChange={(scope) => {
                    setSelectionState((current) => ({
                      ...current,
                      scope,
                    }))
                    setReportState((current) => ({
                      ...current,
                      evaluatorSource:
                        scope === 'university' ? 'combined' : current.evaluatorSource,
                      sectionPage: 0,
                    }))
                  }}
                  className="w-full sm:w-auto"
                />

                {selectionState.scope === 'department' ? (
                  <DepartmentFilterDropdown
                    id="university-admin-evaluation-report-department"
                    label="Department"
                    value={selectionState.departmentId}
                    onValueChange={(departmentId) =>
                      setSelectionState((current) => ({
                        ...current,
                        departmentId,
                      }))
                    }
                    options={departmentOptions}
                    placeholder={
                      departmentOptions.length > 0
                        ? 'Select Department'
                        : 'No Departments Available'
                    }
                    searchPlaceholder="Search department..."
                    allowClear
                    disabled={selectorQuery.isPending || departmentOptions.length === 0}
                    showDepartmentHead={false}
                    containerClassName="w-full sm:w-[18rem]"
                    labelClassName={dashboardFilterLabelClassName}
                    triggerClassName={dashboardEnabledTriggerClassName}
                  />
                ) : null}
              </ResultsReportControls>

              <div className="mt-4">
                <ResultsLegendCard
                  expanded={reportLegendExpanded}
                  onToggle={() => setReportLegendExpanded((current) => !current)}
                />
              </div>

              {departmentSelectionNeeded ? (
                selectorQuery.isPending && departmentOptions.length === 0 ? (
                  <section className="mt-8">
                    <AnalysisLoadingState label="Loading the departments available for this period." />
                  </section>
                ) : selectorQuery.error && departmentOptions.length === 0 ? (
                  <section className="mt-8">
                    <AnalysisSurfaceState
                      title="We couldn’t load the department options"
                      description="Try again after confirming the overview contract is reachable."
                      tone="error"
                    />
                  </section>
                ) : departmentOptions.length === 0 ? (
                  <section className="mt-8">
                    <AnalysisSurfaceState
                      title="No departments are available for this period"
                      description="This university period does not expose any department-scoped template-detail results yet."
                    />
                  </section>
                ) : (
                  <section className="mt-8">
                    <AnalysisSurfaceState
                      title="Select a department to load detailed results"
                      description="Choose a department in the filters above to render the department-level template-detail report."
                    />
                  </section>
                )
              ) : null}

              {response && !response.empty_state.is_empty ? (
                <>
                  <div className="mt-4">
                    <ResultsTemplateSections
                      sections={response.collections.sections}
                      templateMode={response.summary.template_mode}
                      pageIndex={reportState.sectionPage}
                      onPageChange={(sectionPage) =>
                        setReportState((current) => ({
                          ...current,
                          sectionPage,
                        }))
                      }
                      overallQualitativeScore={response.summary.qualitative_score}
                      openEndedResponsesQueryKeyBase={[
                        'evaluations',
                        'analysis',
                        'results',
                        'university',
                        'open-ended-responses',
                        {
                          ...selectedResultQuery,
                          scope: selectionState.scope,
                          departmentId:
                            selectionState.scope === 'department'
                              ? Number(selectionState.departmentId)
                              : undefined,
                          evaluatorSource: reportState.evaluatorSource,
                        },
                      ]}
                      loadOpenEndedResponses={({ templateQuestionId, sentiment, page, pageSize }) =>
                        getUniversityAnalysisOpenEndedResponses({
                          timeframe_id: selectedPeriod?.timeframe_id ?? undefined,
                          source_kind: selectedPeriod?.source_kind ?? undefined,
                          school_year_label: selectedPeriod?.school_year_label ?? undefined,
                          semester: selectedPeriod?.semester ?? undefined,
                          assessment_period: selectedPeriod?.assessment_period ?? undefined,
                          scope: selectionState.scope,
                          department_id:
                            selectionState.scope === 'department'
                              ? Number(selectionState.departmentId)
                              : undefined,
                          evaluator_source: toAnalysisApiEvaluatorSource(
                            reportState.evaluatorSource,
                          ),
                          template_question_id: templateQuestionId,
                          sentiment,
                          page,
                          page_size: pageSize,
                        })
                      }
                    />
                  </div>

                  <div className="mt-6">
                    <ResultsTemplateSummaryFooter summary={response.summary} />
                  </div>
                </>
              ) : null}
            </>
          ) : null}

          <div className="mt-8 flex justify-center border-t border-border pt-6">
            <Button
              type="button"
              onClick={handleGenerateReport}
              disabled={!canGenerateReport}
              className="h-11 rounded-lg px-6"
            >
              Generate Report
            </Button>
          </div>
        </section>
      </div>
    )
  }

  if (viewMode === 'summary') {
    return renderSummaryView()
  }

  if (viewMode === 'report') {
    return renderReportView()
  }

  return renderListView()
}
