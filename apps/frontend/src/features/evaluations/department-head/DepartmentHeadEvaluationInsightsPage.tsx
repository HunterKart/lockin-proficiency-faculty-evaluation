import { useDeferredValue, useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Eye, RotateCcw, Search } from 'lucide-react'

import { fetchCurrentUserProfile } from '@/api/auth'
import type {
  AnalysisResultPeriodRecordMetadata,
  AnalysisResultDepartmentScope,
  AnalysisResultUiEvaluatorSource,
  AnalysisTextResponseItem,
  DepartmentRecordItem,
} from '@/api/evaluations/analysis'
import { getDepartmentAnalysisOpenEndedResponses } from '@/api/evaluations/analysis'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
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
  ResultsComparisonCard,
  ResultsCriteriaBreakdownCard,
  ResultsFeedbackBucketsCard,
  ResultsLegendCard,
  ResultsMetricCards,
  ResultsRemarksCard,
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
  toReportCenterSubject,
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
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardPeriodFilterContainerClassName,
  dashboardSemesterFilterContainerClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  departmentAnalysisOverviewQueryOptions,
  departmentAnalysisTemplateDetailQueryOptions,
  useDepartmentAnalysisRecords,
} from '@/hooks/useEvaluationAnalysis'

type ViewMode = 'list' | 'summary' | 'report'
type ScopeValue = Extract<AnalysisResultDepartmentScope, 'department' | 'self'>

type Screen1State = {
  search: string
  academicYear: string
  semester: string
  assessmentPeriod: string
  page: number
  pageSize: number
}

type SummaryState = {
  scope: ScopeValue
  feedbackTab: ResultsFeedbackTabValue
  feedbackPages: ReturnType<typeof createDefaultResultsFeedbackPages>
  remarkPage: number
}

type ReportState = {
  scope: ScopeValue
  evaluatorSource: AnalysisResultUiEvaluatorSource
  subjectValue: string
  sectionPage: number
}

const DEFAULT_PAGE_SIZE = 5
const OVERALL_SUBJECT_VALUE = 'overall'
const EMPTY_RECORDS: DepartmentRecordItem[] = []

function createDefaultSummaryState(): SummaryState {
  return {
    scope: 'department',
    feedbackTab: 'all',
    feedbackPages: createDefaultResultsFeedbackPages(),
    remarkPage: 0,
  }
}

function createDefaultReportState(summaryState?: SummaryState): ReportState {
  return {
    scope: summaryState?.scope ?? 'department',
    evaluatorSource: 'combined',
    subjectValue: OVERALL_SUBJECT_VALUE,
    sectionPage: 0,
  }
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

export default function DepartmentHeadEvaluationInsightsPage(): JSX.Element {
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
  const [summaryState, setSummaryState] = useState<SummaryState>(createDefaultSummaryState())
  const [reportState, setReportState] = useState<ReportState>(createDefaultReportState())

  const deferredSearch = useDeferredValue(screen1State.search.trim().toLowerCase())
  const hasActiveScreen1Filters =
    screen1State.search.trim().length > 0 ||
    screen1State.academicYear.length > 0 ||
    screen1State.semester.length > 0 ||
    screen1State.assessmentPeriod.length > 0

  const recordsQuery = useDepartmentAnalysisRecords({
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

  const summaryQuery = useQuery({
    ...departmentAnalysisOverviewQueryOptions({
      ...(selectedResultQuery ?? {}),
      scope: summaryState.scope,
    }),
    enabled: viewMode === 'summary' && selectedResultQuery != null,
  })
  const reportQuery = useQuery({
    ...departmentAnalysisTemplateDetailQueryOptions({
      ...(selectedResultQuery ?? {}),
      scope: reportState.scope,
      evaluatorSource: toAnalysisApiEvaluatorSource(
        reportState.scope === 'self' ? 'students' : reportState.evaluatorSource,
      ),
      subjectId:
        reportState.scope === 'self' && reportState.subjectValue !== OVERALL_SUBJECT_VALUE
          ? Number(reportState.subjectValue)
          : undefined,
    }),
    enabled: viewMode === 'report' && selectedResultQuery != null,
  })
  const profileQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: fetchCurrentUserProfile,
    enabled: viewMode === 'report',
  })
  const summaryLoading =
    viewMode === 'summary' && (summaryQuery.isPending || summaryQuery.isFetching)
  const reportLoading = viewMode === 'report' && (reportQuery.isPending || reportQuery.isFetching)
  const profileLoading =
    viewMode === 'report' && (profileQuery.isPending || profileQuery.isFetching)

  const summaryResponse = summaryLoading ? null : (summaryQuery.data ?? null)
  const reportResponse = reportLoading ? null : (reportQuery.data ?? null)
  const selfAvailable = summaryResponse?.self_available ?? reportResponse?.self_available ?? false
  const reportIsSelfScope = reportState.scope === 'self'
  const effectiveReportEvaluatorSource = reportIsSelfScope
    ? 'students'
    : reportState.evaluatorSource

  const reportSubjectVisible = reportIsSelfScope && effectiveReportEvaluatorSource !== 'dept_head'
  const reportEvaluationSourceOptions = useMemo<SelectFieldOption[]>(() => {
    if (reportIsSelfScope) {
      return ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS.filter((option) => option.value === 'students')
    }

    const availableSources = reportResponse?.evaluator_source.available ?? []
    return ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS.filter((option) => {
      if (option.value === 'students') {
        return availableSources.includes('student')
      }
      if (option.value === 'dept_head') {
        return availableSources.includes('department_head')
      }
      return availableSources.includes('combined')
    })
  }, [reportIsSelfScope, reportResponse?.evaluator_source.available])
  const reportSubjectOptions = useMemo<SelectFieldOption[]>(() => {
    return [
      { value: OVERALL_SUBJECT_VALUE, label: 'Overall' },
      ...(reportQuery.data?.subject_options ?? []).map((subject) => ({
        value: String(subject.subject_id),
        label: subject.subject_code
          ? `${subject.subject_code} • ${subject.subject_name}`
          : subject.subject_name,
      })),
    ]
  }, [reportQuery.data?.subject_options])

  useEffect(() => {
    if (!reportSubjectVisible && reportState.subjectValue !== OVERALL_SUBJECT_VALUE) {
      setReportState((current) => ({
        ...current,
        subjectValue: OVERALL_SUBJECT_VALUE,
      }))
    }
  }, [reportState.subjectValue, reportSubjectVisible])

  useEffect(() => {
    if (viewMode !== 'report' || reportLoading) {
      return
    }

    const validValues = new Set(reportSubjectOptions.map((option) => option.value))
    if (!validValues.has(reportState.subjectValue)) {
      setReportState((current) => ({
        ...current,
        subjectValue: OVERALL_SUBJECT_VALUE,
      }))
    }
  }, [reportLoading, reportState.subjectValue, reportSubjectOptions, viewMode])

  useEffect(() => {
    if (viewMode !== 'report' || reportIsSelfScope) {
      return
    }

    const validValues = new Set(reportEvaluationSourceOptions.map((option) => option.value))
    if (validValues.size > 0 && !validValues.has(reportState.evaluatorSource)) {
      setReportState((current) => ({
        ...current,
        evaluatorSource: reportEvaluationSourceOptions[0]?.value as typeof current.evaluatorSource,
        subjectValue: OVERALL_SUBJECT_VALUE,
      }))
    }
  }, [reportEvaluationSourceOptions, reportIsSelfScope, reportState.evaluatorSource, viewMode])

  function openRecord(record: DepartmentRecordItem): void {
    setSelectedPeriod(record.period)
    const nextSummaryState = createDefaultSummaryState()
    setSummaryState(nextSummaryState)
    setReportState(createDefaultReportState(nextSummaryState))
    setViewMode('summary')
  }

  function handleOpenDetailedResults(): void {
    setReportState(createDefaultReportState(summaryState))
    setViewMode('report')
  }

  function getSelectedSubjectPrefillValue(): string {
    if (!reportSubjectVisible || reportState.subjectValue === OVERALL_SUBJECT_VALUE) {
      return ''
    }

    const selectedSubject =
      reportQuery.data?.subject_options.find(
        (subject) => String(subject.subject_id) === reportState.subjectValue,
      ) ?? null

    return toReportCenterSubject(
      selectedSubject?.subject_code ?? selectedSubject?.subject_name ?? '',
    )
  }

  function handleGenerateReport(): void {
    const activeResponse = reportQuery.data ?? null
    if (activeResponse?.empty_state.is_empty) {
      return
    }

    const activePeriod = activeResponse?.period ?? selectedPeriod ?? null
    const activeScope = activeResponse?.scope ?? recordsQuery.data?.scope ?? null
    if (!activePeriod || !activeScope) {
      return
    }

    redirectToReportCenter({
      reportType: 'summary',
      scope: reportState.scope,
      academicYear: toReportCenterAcademicYear(activePeriod.school_year_label ?? ''),
      semester: toReportCenterSemester(activePeriod.semester ?? ''),
      period: toReportCenterPeriod(activePeriod.assessment_period ?? ''),
      evaluationSource:
        reportState.scope === 'self'
          ? 'students'
          : toReportCenterEvaluationSource(reportState.evaluatorSource),
      subject: reportState.scope === 'self' ? getSelectedSubjectPrefillValue() : '',
      departmentId: String(activeScope.department_id),
      departmentName: activeScope.department_name,
      facultyName:
        reportState.scope === 'self'
          ? `${profileQuery.data?.first_name ?? ''} ${profileQuery.data?.last_name ?? ''}`.trim() ||
            undefined
          : undefined,
      origin: 'evaluation_result',
    })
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

  function renderListView(): JSX.Element {
    return (
      <section className="space-y-6">
        <PageSectionIntro
          eyebrow="Evaluation Analytics"
          title="Evaluation Results"
          description="Browse department evaluation periods and open the approved summary and template-detail flow for each one."
        />

        <section className={dashboardControlBarContainerClassName}>
          <FiltersToolbar
            className="border-none bg-transparent p-0 shadow-none"
            searchClassName={dashboardControlBarLeftGroupClassName}
            filtersClassName={dashboardControlBarRightGroupClassName}
            search={
              <div className="relative w-full min-[1280px]:w-[22rem]">
                <label htmlFor="department-head-evaluation-results-search" className="sr-only">
                  Search evaluation results
                </label>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="department-head-evaluation-results-search"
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
                  id="department-head-evaluation-results-academic-year"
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
                  id="department-head-evaluation-results-semester"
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
                  id="department-head-evaluation-results-assessment-period"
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
            <Table className="min-w-[760px]" aria-label="Department evaluation results records">
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-5 py-4 text-primary">Academic Year</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Semester</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Assessment Period</TableHead>
                  <TableHead className="px-5 py-4 text-primary">
                    Overall Department Rating
                  </TableHead>
                  <TableHead className="px-5 py-4 text-right text-primary">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recordsLoading ? (
                  <PageTableMessageRow colSpan={5} pageSize={screen1State.pageSize}>
                    <AnalysisLoadingState label="Loading department evaluation result records." />
                  </PageTableMessageRow>
                ) : recordsQuery.isError ? (
                  <PageTableMessageRow colSpan={5} pageSize={screen1State.pageSize}>
                    <AnalysisSurfaceState
                      title="We couldn’t load the department evaluation results"
                      description="Try again after confirming the records contract is reachable."
                      tone="error"
                    />
                  </PageTableMessageRow>
                ) : paginatedRecords.length === 0 ? (
                  <PageTableMessageRow
                    colSpan={5}
                    pageSize={screen1State.pageSize}
                    className="text-center text-sm text-muted-foreground"
                  >
                    No evaluation result records matched the current search and filters.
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
                      pageSize: screen1State.pageSize,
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
    const response = summaryResponse
    const selfScopeDisabled = !selfAvailable
    const overallFeedbackBuckets = response
      ? combineOverallFeedbackBuckets(
          response.collections.student_feedback,
          response.collections.department_head_remarks,
        )
      : null
    const visibleDepartmentHeadRemarks =
      summaryState.scope === 'self'
        ? (response?.collections.department_head_remarks.filter(
            (remark) => !remark.authored_by_current_user,
          ) ?? [])
        : (response?.collections.department_head_remarks ?? [])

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
              onClick={handleOpenDetailedResults}
              disabled={!response || response.empty_state.is_empty}
              className="h-11 rounded-xl px-5 self-start lg:self-center"
            >
              View Detailed Results
            </Button>
          </div>

          <section className="rounded-[1.25rem] border border-border bg-background/80 px-4 py-4 shadow-sm sm:px-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <ResultsSegmentedControl
                label="Evaluation Scope"
                value={summaryState.scope}
                options={[
                  { value: 'department', label: 'Department' },
                  { value: 'self', label: 'Self', disabled: selfScopeDisabled },
                ]}
                onChange={(scope) =>
                  setSummaryState((current) => ({
                    ...current,
                    scope,
                    feedbackTab: 'all',
                    feedbackPages: createDefaultResultsFeedbackPages(),
                    remarkPage: 0,
                  }))
                }
              />
            </div>
          </section>
        </section>

        {summaryLoading ? (
          <AnalysisLoadingState label="Loading the department-head evaluation overview for the selected period." />
        ) : null}

        {summaryQuery.error ? (
          <AnalysisSurfaceState
            title="We couldn’t load the evaluation overview"
            description="Try again after confirming the overview contract is reachable."
            tone="error"
          />
        ) : null}

        {response?.incomplete_result_warning.has_warning ? (
          <ResultsWarningBanner description="At least one analysis batch failed for this period, so the summary and qualitative collections may be incomplete until the pipeline is rerun." />
        ) : null}

        {response?.empty_state.is_empty ? (
          <AnalysisSurfaceState
            title="No evaluation overview is available yet"
            description="This period does not have a materialized evaluation overview for the selected scope."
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

            <section>
              <ResultsComparisonCard
                title={
                  response.collections.comparison_chart.title ||
                  (summaryState.scope === 'self'
                    ? 'Your Score vs Department Average'
                    : 'Department vs University Average')
                }
                comparison={response.collections.comparison_chart}
              />
            </section>

            <section>
              <ResultsCriteriaBreakdownCard breakdown={response.collections.criteria_breakdown} />
            </section>

            {summaryState.scope === 'department' ? (
              <ResultsFeedbackBucketsCard
                title="Overall Feedback"
                subtitle="Student feedback and department-head remarks are combined into one sentiment-based view for the department scope."
                buckets={
                  overallFeedbackBuckets ?? {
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
                emptyMessage="No combined feedback is available for this scope."
                showEvaluatorRole
              />
            ) : (
              <section
                className={
                  visibleDepartmentHeadRemarks.length > 0
                    ? 'grid gap-4 xl:grid-cols-2'
                    : 'space-y-4'
                }
              >
                <ResultsFeedbackBucketsCard
                  title="Student Feedback"
                  subtitle="Your received student feedback is organized into sentiment tabs and rendered from the original text body."
                  buckets={response.collections.student_feedback}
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
                  emptyMessage="No student feedback is available for this scope."
                  className="h-full"
                />
                {visibleDepartmentHeadRemarks.length > 0 ? (
                  <ResultsRemarksCard
                    title="Department Head Remark"
                    subtitle="Remarks stay anonymous and use the original submitted text."
                    remarks={visibleDepartmentHeadRemarks}
                    page={summaryState.remarkPage}
                    onPageChange={(remarkPage) =>
                      setSummaryState((current) => ({
                        ...current,
                        remarkPage,
                      }))
                    }
                    emptyMessage="No department-head remarks are available for this scope."
                    className="h-full"
                  />
                ) : null}
              </section>
            )}
          </>
        ) : null}
      </div>
    )
  }

  function renderReportView(): JSX.Element {
    const response = reportResponse
    const universityName = profileQuery.data?.university_name?.trim() || 'Loading university...'
    const facultyName =
      `${profileQuery.data?.first_name ?? ''} ${profileQuery.data?.last_name ?? ''}`.trim()
    const termLine = response ? formatResultsOverviewTerm(response.period) : 'Loading period...'
    const reportSelfScopeDisabled = !selfAvailable
    const identityLabel = reportState.scope === 'self' ? 'Department Head' : 'Department'
    const identityValue =
      reportState.scope === 'self'
        ? facultyName || 'Loading faculty...'
        : (response?.scope.department_name ?? 'Loading department...')
    const identitySubtext =
      reportState.scope === 'self'
        ? (response?.scope.department_name ?? recordsQuery.data?.scope.department_name ?? undefined)
        : undefined
    const showReportLoading = reportLoading || profileLoading
    const canGenerateReport =
      response != null &&
      selectedPeriod != null &&
      !response.empty_state.is_empty &&
      !showReportLoading &&
      reportQuery.error == null &&
      profileQuery.error == null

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
            identitySubtext={identitySubtext}
            action={<ResultsRespondentsMeta count={response?.summary.respondents_count ?? 0} />}
          />

          {showReportLoading ? (
            <div className="mt-8">
              <AnalysisLoadingState label="Loading the template-based evaluation report." />
            </div>
          ) : null}

          {reportQuery.error ? (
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
              <ResultsWarningBanner description="This template report is backed by the same incomplete analysis run shown on the summary screen, so qualitative detail may still be partial." />
            </div>
          ) : null}

          {response?.empty_state.is_empty ? (
            <div className="mt-8">
              <AnalysisSurfaceState
                title="No template-based evaluation report is available yet"
                description="This period does not have a materialized template-detail report for the selected scope."
              />
            </div>
          ) : null}

          {response && !response.empty_state.is_empty ? (
            <>
              <ResultsReportControls>
                <SelectField
                  id="department-head-evaluation-report-source"
                  label="Evaluation Source"
                  value={effectiveReportEvaluatorSource}
                  onValueChange={(value) =>
                    setReportState((current) => ({
                      ...current,
                      evaluatorSource: value as AnalysisResultUiEvaluatorSource,
                      subjectValue:
                        current.scope === 'self' && value !== 'dept_head'
                          ? current.subjectValue
                          : OVERALL_SUBJECT_VALUE,
                      sectionPage: 0,
                    }))
                  }
                  options={reportEvaluationSourceOptions}
                  placeholder="Select Evaluation Source"
                  containerClassName="w-full sm:w-[15rem]"
                  triggerClassName={dashboardEnabledTriggerClassName}
                  disabled={reportIsSelfScope}
                />

                <ResultsSegmentedControl
                  label="Evaluation Scope"
                  value={reportState.scope}
                  options={[
                    { value: 'department', label: 'Department' },
                    { value: 'self', label: 'Self', disabled: reportSelfScopeDisabled },
                  ]}
                  onChange={(scope) =>
                    setReportState((current) => ({
                      ...current,
                      scope,
                      evaluatorSource: current.evaluatorSource,
                      subjectValue:
                        scope === 'self' && current.evaluatorSource !== 'dept_head'
                          ? current.subjectValue
                          : OVERALL_SUBJECT_VALUE,
                      sectionPage: 0,
                    }))
                  }
                  className="w-full sm:w-auto"
                />

                {reportSubjectVisible ? (
                  <SelectField
                    id="department-head-evaluation-report-subject"
                    label="Subject"
                    value={reportState.subjectValue}
                    onValueChange={(subjectValue) =>
                      setReportState((current) => ({
                        ...current,
                        subjectValue,
                        sectionPage: 0,
                      }))
                    }
                    options={reportSubjectOptions}
                    placeholder="Select Subject"
                    containerClassName="w-full sm:w-[18rem]"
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
                    'department',
                    'open-ended-responses',
                    {
                      ...selectedResultQuery,
                      scope: reportState.scope,
                      evaluatorSource: reportState.evaluatorSource,
                      subjectId:
                        reportState.scope === 'self' &&
                        reportState.subjectValue !== OVERALL_SUBJECT_VALUE
                          ? Number(reportState.subjectValue)
                          : undefined,
                    },
                  ]}
                  loadOpenEndedResponses={({ templateQuestionId, sentiment, page, pageSize }) =>
                    getDepartmentAnalysisOpenEndedResponses({
                      timeframe_id: selectedPeriod?.timeframe_id ?? undefined,
                      source_kind: selectedPeriod?.source_kind ?? undefined,
                      school_year_label: selectedPeriod?.school_year_label ?? undefined,
                      semester: selectedPeriod?.semester ?? undefined,
                      assessment_period: selectedPeriod?.assessment_period ?? undefined,
                      scope: reportState.scope,
                      evaluator_source: toAnalysisApiEvaluatorSource(reportState.evaluatorSource),
                      subject_id:
                        reportState.scope === 'self' &&
                        reportState.subjectValue !== OVERALL_SUBJECT_VALUE
                          ? Number(reportState.subjectValue)
                          : undefined,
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
