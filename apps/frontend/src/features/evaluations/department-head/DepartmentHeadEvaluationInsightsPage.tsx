import { useDeferredValue, useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Eye, RotateCcw, Search } from 'lucide-react'

import { fetchCurrentUserProfile } from '@/api/auth'
import type {
  AnalysisResultDepartmentScope,
  AnalysisResultUiEvaluatorSource,
  AnalysisTextResponseItem,
  DepartmentRecordItem,
} from '@/api/evaluations/analysis'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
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
  buildDashboardAcademicYearOptions,
  buildDashboardAssessmentOptions,
  buildDashboardSemesterOptions,
  getAnalysisRecordSelectionKey,
  getAnalysisRecordSelector,
  normalizeDashboardAssessmentFilterValue,
  normalizeDashboardSemesterFilterValue,
} from '@/features/evaluations/shared/analysis-dashboard-periods'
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
  toReportCenterSubject,
} from '@/features/evaluations/shared/report-center-prefill'
import {
  buildResultsSearchText,
  createDefaultResultsFeedbackPages,
  formatNormalizedResultsScore,
  formatResultsOverviewTerm,
  formatResultsPeriodTerm,
  toReportCenterPeriodFromAnalysisPeriod,
  toReportCenterSemesterFromAnalysisPeriod,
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

export default function DepartmentHeadEvaluationInsightsPage(): JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [reportLegendExpanded, setReportLegendExpanded] = useState(true)
  const [selectedRecordKey, setSelectedRecordKey] = useState<string | null>(null)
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

  const recordsQuery = useDepartmentAnalysisRecords()
  const records = recordsQuery.data?.records ?? EMPTY_RECORDS
  const selectedRecord = useMemo(
    () =>
      records.find(
        (record) => getAnalysisRecordSelectionKey(record.period) === selectedRecordKey,
      ) ?? null,
    [records, selectedRecordKey],
  )
  const selectedRecordSelector = getAnalysisRecordSelector(selectedRecord?.period)
  const academicYearOptions = useMemo(() => buildDashboardAcademicYearOptions(records), [records])
  const semesterOptions = useMemo(
    () => buildDashboardSemesterOptions(records, screen1State.academicYear),
    [records, screen1State.academicYear],
  )
  const assessmentOptions = useMemo(
    () =>
      buildDashboardAssessmentOptions(records, screen1State.academicYear, screen1State.semester),
    [records, screen1State.academicYear, screen1State.semester],
  )

  const filteredRecords = useMemo(() => {
    return records.filter((record) => {
      const matchesSearch =
        deferredSearch.length === 0 ||
        buildResultsSearchText(record.period).includes(deferredSearch)
      if (!matchesSearch) {
        return false
      }
      if (
        screen1State.academicYear &&
        record.period.school_year_label !== screen1State.academicYear
      ) {
        return false
      }
      if (screen1State.semester && record.period.semester !== screen1State.semester) {
        return false
      }
      if (
        screen1State.assessmentPeriod &&
        record.period.assessment_period !== screen1State.assessmentPeriod
      ) {
        return false
      }
      return true
    })
  }, [
    records,
    deferredSearch,
    screen1State.academicYear,
    screen1State.assessmentPeriod,
    screen1State.semester,
  ])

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
    page: screen1State.page,
    pageSize: screen1State.pageSize,
    totalItems: filteredRecords.length,
    totalPages:
      filteredRecords.length === 0 ? 0 : Math.ceil(filteredRecords.length / screen1State.pageSize),
  }
  const paginatedRecords = useMemo(() => {
    const startIndex = (screen1State.page - 1) * screen1State.pageSize
    return filteredRecords.slice(startIndex, startIndex + screen1State.pageSize)
  }, [filteredRecords, screen1State.page, screen1State.pageSize])

  const summaryQuery = useQuery({
    ...departmentAnalysisOverviewQueryOptions({
      ...selectedRecordSelector,
      scope: summaryState.scope,
    }),
    enabled: viewMode === 'summary' && selectedRecordKey != null,
  })
  const reportQuery = useQuery({
    ...departmentAnalysisTemplateDetailQueryOptions({
      ...selectedRecordSelector,
      scope: reportState.scope,
      evaluatorSource: toAnalysisApiEvaluatorSource(
        reportState.scope === 'self' ? 'students' : reportState.evaluatorSource,
      ),
      subjectId:
        reportState.scope === 'self' && reportState.subjectValue !== OVERALL_SUBJECT_VALUE
          ? Number(reportState.subjectValue)
          : undefined,
    }),
    enabled: viewMode === 'report' && selectedRecordKey != null,
  })
  const profileQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: fetchCurrentUserProfile,
    enabled: viewMode === 'report',
  })

  const summaryResponse = summaryQuery.data ?? null
  const reportResponse = reportQuery.data ?? null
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

    return ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS
  }, [reportIsSelfScope])
  const reportSubjectOptions = useMemo<SelectFieldOption[]>(() => {
    return [
      { value: OVERALL_SUBJECT_VALUE, label: 'Overall' },
      ...(reportResponse?.subject_options ?? []).map((subject) => ({
        value: String(subject.subject_id),
        label: subject.subject_code
          ? `${subject.subject_code} • ${subject.subject_name}`
          : subject.subject_name,
      })),
    ]
  }, [reportResponse])

  useEffect(() => {
    if (!reportSubjectVisible && reportState.subjectValue !== OVERALL_SUBJECT_VALUE) {
      setReportState((current) => ({
        ...current,
        subjectValue: OVERALL_SUBJECT_VALUE,
      }))
    }
  }, [reportState.subjectValue, reportSubjectVisible])

  useEffect(() => {
    if (viewMode !== 'report') {
      return
    }

    const validValues = new Set(reportSubjectOptions.map((option) => option.value))
    if (!validValues.has(reportState.subjectValue)) {
      setReportState((current) => ({
        ...current,
        subjectValue: OVERALL_SUBJECT_VALUE,
      }))
    }
  }, [reportState.subjectValue, reportSubjectOptions, viewMode])

  function openRecord(record: DepartmentRecordItem): void {
    setSelectedRecordKey(getAnalysisRecordSelectionKey(record.period))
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
    const activePeriod = reportQuery.data?.period ?? selectedRecord?.period ?? null
    const activeScope = reportQuery.data?.scope ?? recordsQuery.data?.scope ?? null
    if (!activePeriod || !activeScope) {
      return
    }

    redirectToReportCenter({
      reportType: 'summary',
      scope: reportState.scope,
      academicYear: toReportCenterAcademicYear(activePeriod.school_year_label ?? ''),
      semester: toReportCenterSemesterFromAnalysisPeriod(activePeriod),
      period: toReportCenterPeriodFromAnalysisPeriod(activePeriod),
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
                      semester: normalizeDashboardSemesterFilterValue(value),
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
                      assessmentPeriod: normalizeDashboardAssessmentFilterValue(value),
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
                {recordsQuery.isPending ? (
                  <TableRow>
                    <TableCell colSpan={5} className="px-5 py-10">
                      <AnalysisLoadingState label="Loading department evaluation result records." />
                    </TableCell>
                  </TableRow>
                ) : recordsQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={5} className="px-5 py-10">
                      <AnalysisSurfaceState
                        title="We couldn’t load the department evaluation results"
                        description="Try again after confirming the records contract is reachable."
                        tone="error"
                      />
                    </TableCell>
                  </TableRow>
                ) : paginatedRecords.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="px-5 py-12 text-center text-sm text-muted-foreground"
                    >
                      No evaluation result records matched the current search and filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedRecords.map((record) => (
                    <TableRow
                      key={
                        getAnalysisRecordSelectionKey(record.period) ??
                        record.period.run_id ??
                        record.period.period_label ??
                        'record'
                      }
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
                  ))
                )}
              </TableBody>
            </Table>
          </div>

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
              disabled={filteredRecords.length === 0}
              isUpdating={screen1State.search.trim().toLowerCase() !== deferredSearch}
              updatingLabel="Refreshing results"
            />
          </div>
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

        {summaryQuery.isPending ? (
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
    const canGenerateReport =
      selectedRecordKey != null &&
      !reportQuery.isPending &&
      !profileQuery.isPending &&
      reportQuery.error == null &&
      profileQuery.error == null &&
      reportResponse?.period.details_available !== false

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

          {reportQuery.isPending || profileQuery.isPending ? (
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
