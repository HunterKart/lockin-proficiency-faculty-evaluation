import { useDeferredValue, useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Eye, Search } from 'lucide-react'

import { fetchCurrentUserProfile } from '@/api/auth'
import type {
  AnalysisDepartmentOption,
  AnalysisResultUiEvaluatorSource,
  AnalysisResultUniversityScope,
  UniversityRecordItem,
} from '@/api/evaluations/analysis'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SelectField } from '@/components/ui/select-field'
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
} from '@/features/evaluations/shared/analysis-dashboard-periods'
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
  ResultsRemarksCard,
  ResultsReportHeader,
  ResultsSegmentedControl,
  ResultsTemplateSections,
  ResultsTemplateSummaryFooter,
  ResultsWarningBanner,
} from '@/features/evaluations/shared/evaluation-results-components'
import {
  buildResultsSearchText,
  formatNormalizedResultsScore,
  formatResultsOverviewTerm,
  formatResultsPeriodTerm,
  getResultsRange,
} from '@/features/evaluations/shared/evaluation-results-utils'
import {
  dashboardAcademicYearFilterContainerClassName,
  dashboardControlBarContainerClassName,
  dashboardControlBarContentClassName,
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

type SummaryState = {
  scope: ScopeValue
  departmentId: string | null
  criteriaSource: AnalysisResultUiEvaluatorSource
  criteriaPage: number
  feedbackPages: {
    positive: number
    neutral: number
    negative: number
  }
  remarkPage: number
}

type ReportState = {
  scope: ScopeValue
  departmentId: string | null
  evaluatorSource: AnalysisResultUiEvaluatorSource
  sectionPage: number
  legendExpanded: boolean
}

const DEFAULT_PAGE_SIZE = 5
const EMPTY_RECORDS: UniversityRecordItem[] = []
const EMPTY_DEPARTMENTS: AnalysisDepartmentOption[] = []
const WARNING_ACTION_CLASS_NAME =
  'inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium leading-6 transition-colors hover:bg-muted hover:text-foreground'

function createDefaultSummaryState(): SummaryState {
  return {
    scope: 'university',
    departmentId: null,
    criteriaSource: 'combined',
    criteriaPage: 0,
    feedbackPages: {
      positive: 0,
      neutral: 0,
      negative: 0,
    },
    remarkPage: 0,
  }
}

function createDefaultReportState(summaryState?: SummaryState): ReportState {
  return {
    scope: summaryState?.scope ?? 'university',
    departmentId: summaryState?.departmentId ?? null,
    evaluatorSource:
      summaryState?.scope === 'department' ? (summaryState.criteriaSource ?? 'combined') : 'combined',
    sectionPage: 0,
    legendExpanded: true,
  }
}

export default function UniversityAdminEvaluationInsightsPage(): JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [selectedPeriodId, setSelectedPeriodId] = useState<number | null>(null)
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

  const recordsQuery = useUniversityAnalysisRecords()
  const records = recordsQuery.data?.records ?? EMPTY_RECORDS
  const selectedRecord = useMemo(
    () => records.find((record) => record.period.period_id === selectedPeriodId) ?? null,
    [records, selectedPeriodId],
  )

  const academicYearOptions = useMemo(() => buildDashboardAcademicYearOptions(records), [records])
  const semesterOptions = useMemo(
    () => buildDashboardSemesterOptions(records, screen1State.academicYear),
    [records, screen1State.academicYear],
  )
  const assessmentOptions = useMemo(
    () =>
      buildDashboardAssessmentOptions(
        records,
        screen1State.academicYear,
        screen1State.semester,
      ),
    [records, screen1State.academicYear, screen1State.semester],
  )

  const filteredRecords = useMemo(() => {
    return records.filter((record) => {
      const matchesSearch =
        deferredSearch.length === 0 || buildResultsSearchText(record.period).includes(deferredSearch)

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
      filteredRecords.length === 0
        ? 0
        : Math.ceil(filteredRecords.length / screen1State.pageSize),
  }
  const { start, end } = getResultsRange(pagination)
  const paginatedRecords = useMemo(() => {
    const startIndex = (screen1State.page - 1) * screen1State.pageSize
    return filteredRecords.slice(startIndex, startIndex + screen1State.pageSize)
  }, [filteredRecords, screen1State.page, screen1State.pageSize])

  const selectorQuery = useQuery({
    ...universityAnalysisOverviewQueryOptions({
      periodId: selectedPeriodId ?? 0,
      scope: 'university',
    }),
    enabled: selectedPeriodId != null && (viewMode === 'summary' || viewMode === 'report'),
  })

  const summaryQueryEnabled =
    viewMode === 'summary' &&
    selectedPeriodId != null &&
    (summaryState.scope === 'university' || summaryState.departmentId != null)
  const summaryQuery = useQuery({
    ...universityAnalysisOverviewQueryOptions({
      periodId: selectedPeriodId ?? 0,
      scope: summaryState.scope,
      departmentId:
        summaryState.scope === 'department' && summaryState.departmentId
          ? Number(summaryState.departmentId)
          : undefined,
    }),
    enabled: summaryQueryEnabled,
  })

  const reportQueryEnabled =
    viewMode === 'report' &&
    selectedPeriodId != null &&
    (reportState.scope === 'university' || reportState.departmentId != null)
  const reportQuery = useQuery({
    ...universityAnalysisTemplateDetailQueryOptions({
      periodId: selectedPeriodId ?? 0,
      scope: reportState.scope,
      departmentId:
        reportState.scope === 'department' && reportState.departmentId
          ? Number(reportState.departmentId)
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

  const availableDepartments =
    selectorQuery.data?.available_departments ??
    summaryQuery.data?.available_departments ??
    reportQuery.data?.available_departments ??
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

  useEffect(() => {
    const validDepartmentIds = new Set(
      availableDepartments.map((department) => String(department.department_id)),
    )
    if (
      summaryState.departmentId &&
      !validDepartmentIds.has(summaryState.departmentId)
    ) {
      setSummaryState((current) => ({
        ...current,
        departmentId: null,
      }))
    }
    if (reportState.departmentId && !validDepartmentIds.has(reportState.departmentId)) {
      setReportState((current) => ({
        ...current,
        departmentId: null,
      }))
    }
  }, [availableDepartments, reportState.departmentId, summaryState.departmentId])

  useEffect(() => {
    if (reportState.scope === 'university' && reportState.evaluatorSource !== 'combined') {
      setReportState((current) => ({
        ...current,
        evaluatorSource: 'combined',
      }))
    }
  }, [reportState.evaluatorSource, reportState.scope])

  const selectedSummaryDepartment = useMemo(
    () =>
      availableDepartments.find(
        (department) => String(department.department_id) === summaryState.departmentId,
      ) ?? null,
    [availableDepartments, summaryState.departmentId],
  )
  const selectedReportDepartment = useMemo(
    () =>
      availableDepartments.find(
        (department) => String(department.department_id) === reportState.departmentId,
      ) ?? null,
    [availableDepartments, reportState.departmentId],
  )

  function openRecord(record: UniversityRecordItem): void {
    setSelectedPeriodId(record.period.period_id ?? null)
    const nextSummaryState = createDefaultSummaryState()
    setSummaryState(nextSummaryState)
    setReportState(createDefaultReportState(nextSummaryState))
    setViewMode('summary')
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
          <div className={dashboardControlBarContentClassName}>
            <div className={dashboardControlBarLeftGroupClassName}>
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
            </div>

            <div className={dashboardControlBarRightGroupClassName}>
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
            </div>
          </div>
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
                {recordsQuery.isPending ? (
                  <TableRow>
                    <TableCell colSpan={5} className="px-5 py-10">
                      <AnalysisLoadingState label="Loading university evaluation result records." />
                    </TableCell>
                  </TableRow>
                ) : recordsQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={5} className="px-5 py-10">
                      <AnalysisSurfaceState
                        title="We couldn’t load the university evaluation results"
                        description="Try again after confirming the records contract is reachable."
                        tone="error"
                      />
                    </TableCell>
                  </TableRow>
                ) : paginatedRecords.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="px-5 py-12 text-center text-sm text-muted-foreground">
                      {records.length === 0
                        ? 'No university evaluation result records are available yet.'
                        : 'No evaluation result records matched the current search and filters.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedRecords.map((record) => (
                    <TableRow key={record.period.period_id ?? record.period.run_id} className="h-[4.9rem]">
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

          <div className="flex flex-col gap-4 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Showing <span className="font-semibold text-foreground">{start}</span> to{' '}
              <span className="font-semibold text-foreground">{end}</span> of{' '}
              <span className="font-semibold text-foreground">{filteredRecords.length}</span>{' '}
              results
            </p>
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
    const response = summaryQueryEnabled ? (summaryQuery.data ?? null) : null
    const pageHeading = response
      ? formatResultsOverviewTerm(response.period)
      : selectedRecord
        ? formatResultsPeriodTerm(selectedRecord.period)
        : 'Selected Period'
    const departmentSelectionNeeded =
      summaryState.scope === 'department' && summaryState.departmentId == null
    const canOpenDetailedResults =
      summaryState.scope === 'university' || summaryState.departmentId != null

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
                  {pageHeading}
                </h2>
              </div>
            </div>

            <Button
              type="button"
              size="lg"
              onClick={() => {
                setReportState(createDefaultReportState(summaryState))
                setViewMode('report')
              }}
              disabled={!response || response.empty_state.is_empty || !canOpenDetailedResults}
              className="h-11 rounded-xl px-5 self-start lg:self-center"
            >
              View Detailed Results
            </Button>
          </div>

          <section className="rounded-[1.25rem] border border-border bg-background/80 px-4 py-4 shadow-sm sm:px-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <ResultsSegmentedControl
                label="Evaluation Scope"
                value={summaryState.scope}
                options={[
                  { value: 'university', label: 'University' },
                  { value: 'department', label: 'Department' },
                ]}
                onChange={(scope) =>
                  setSummaryState((current) => ({
                    ...current,
                    scope,
                    criteriaPage: 0,
                    feedbackPages: { positive: 0, neutral: 0, negative: 0 },
                    remarkPage: 0,
                  }))
                }
              />

              {summaryState.scope === 'department' ? (
                <DepartmentFilterDropdown
                  id="university-admin-evaluation-results-summary-department"
                  label="Select Department"
                  value={summaryState.departmentId}
                  onValueChange={(departmentId) =>
                    setSummaryState((current) => ({
                      ...current,
                      departmentId,
                      criteriaPage: 0,
                      feedbackPages: { positive: 0, neutral: 0, negative: 0 },
                      remarkPage: 0,
                    }))
                  }
                  options={departmentOptions}
                  placeholder={
                    departmentOptions.length > 0 ? 'Select Department' : 'No Departments Available'
                  }
                  searchPlaceholder="Search department..."
                  allowClear
                  disabled={selectorQuery.isPending || departmentOptions.length === 0}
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
          selectorQuery.isPending && !selectorQuery.data ? (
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
        ) : summaryQuery.isPending ? (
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
              summaryState.scope === 'university'
                ? 'No university evaluation overview is available yet'
                : 'No department evaluation overview is available yet'
            }
            description={
              summaryState.scope === 'university'
                ? 'This period does not have a materialized university overview yet.'
                : 'This period does not have a materialized overview for the selected department.'
            }
          />
        ) : null}

        {response && !response.empty_state.is_empty ? (
          <>
            <ResultsMetricCards
              academicTermLabel={
                response.summary.academic_term_label ?? formatResultsOverviewTerm(response.period)
              }
              respondentsCount={response.summary.respondents_count}
              overallScore={response.summary.overall_score}
            />

            {summaryState.scope === 'university' ? (
              <>
                <ResultsComparisonCard
                  title={response.collections.comparison_chart.title || 'Department Scores'}
                  comparison={response.collections.comparison_chart}
                  fullWidth
                />

                <section className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
                  <ResultsFeedbackBucketsCard
                    title="University Feedback"
                    subtitle="Student and department-head feedback is grouped together by sentiment and rendered from the original plain-text submission bodies."
                    buckets={response.collections.feedback}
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
                  <ResultsCriteriaBreakdownCard
                    breakdown={response.collections.criteria_breakdown}
                    source={summaryState.criteriaSource}
                    onSourceChange={(criteriaSource) =>
                      setSummaryState((current) => ({
                        ...current,
                        criteriaSource,
                        criteriaPage: 0,
                      }))
                    }
                    pageIndex={summaryState.criteriaPage}
                    onPageChange={(criteriaPage) =>
                      setSummaryState((current) => ({
                        ...current,
                        criteriaPage,
                      }))
                    }
                  />
                </section>
              </>
            ) : (
              <>
                <section className="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
                  <ResultsComparisonCard
                    title={
                      response.collections.comparison_chart.title || 'Department vs University Average'
                    }
                    comparison={response.collections.comparison_chart}
                  />
                  <ResultsCriteriaBreakdownCard
                    breakdown={response.collections.criteria_breakdown}
                    source={summaryState.criteriaSource}
                    onSourceChange={(criteriaSource) =>
                      setSummaryState((current) => ({
                        ...current,
                        criteriaSource,
                        criteriaPage: 0,
                      }))
                    }
                    pageIndex={summaryState.criteriaPage}
                    onPageChange={(criteriaPage) =>
                      setSummaryState((current) => ({
                        ...current,
                        criteriaPage,
                      }))
                    }
                  />
                </section>

                <section className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
                  <ResultsFeedbackBucketsCard
                    title="Student Feedback"
                    subtitle="Department student feedback is grouped by sentiment and rendered from the original text body."
                    buckets={response.collections.student_feedback}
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
                    emptyMessage="No student feedback is available for this department yet."
                  />
                  <ResultsRemarksCard
                    title="Department Head Remark"
                    subtitle="Remarks stay anonymous and use the original submitted text."
                    remarks={response.collections.department_head_remarks}
                    page={summaryState.remarkPage}
                    onPageChange={(remarkPage) =>
                      setSummaryState((current) => ({
                        ...current,
                        remarkPage,
                      }))
                    }
                    emptyMessage="No department-head remarks are available for this department yet."
                  />
                </section>
              </>
            )}
          </>
        ) : null}
      </div>
    )
  }

  function renderReportView(): JSX.Element {
    const response = reportQueryEnabled ? (reportQuery.data ?? null) : null
    const universityName = profileQuery.data?.university_name?.trim() || 'University'
    const termLine = response
      ? formatResultsOverviewTerm(response.period)
      : selectedRecord
        ? formatResultsPeriodTerm(selectedRecord.period)
        : 'Loading period...'
    const departmentSelectionNeeded =
      reportState.scope === 'department' && reportState.departmentId == null
    const identityLabel = reportState.scope === 'department' ? 'Department Name' : 'Report Scope'
    const identityValue =
      reportState.scope === 'department'
        ? (selectedReportDepartment?.department_name ??
          selectedSummaryDepartment?.department_name ??
          'Select Department')
        : 'University-wide Evaluation Results'
    const identitySubtext =
      reportState.scope === 'department'
        ? selectedReportDepartment
          ? 'Department-level aggregate view'
          : 'Select a department from the summary view to load the department-level detailed report.'
        : 'Institution-level aggregate view'
    const evaluatorSourceOptions =
      reportState.scope === 'university'
        ? ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS.map((option) => ({
            ...option,
            disabled: option.value !== 'combined',
          }))
        : ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS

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
          />

          {departmentSelectionNeeded ? (
            <section className="mt-8">
              <AnalysisSurfaceState
                title="Select a department to continue"
                description="Return to the summary view and choose a department to load the department-level evaluation report."
              />
            </section>
          ) : reportQuery.isPending || profileQuery.isPending ? (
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
                  reportState.scope === 'university'
                    ? 'No template-based university report is available yet'
                    : 'No template-based department report is available yet'
                }
                description={
                  reportState.scope === 'university'
                    ? 'This period does not have a materialized university template-detail report yet.'
                    : 'This period does not have a materialized template-detail report for the selected department.'
                }
              />
            </div>
          ) : null}

          {response && !response.empty_state.is_empty ? (
            <>
              <section className="mt-8 rounded-[1.25rem] border border-border bg-card p-5 shadow-sm">
                <div className="grid gap-4 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-end lg:gap-6">
                  <div className="sm:min-w-[11.5rem]">
                    <div className="flex h-11 items-center rounded-xl border border-border bg-background/70 px-4">
                      <span className="text-sm text-muted-foreground">Respondents:</span>
                      <span className="ml-2 text-lg font-semibold tracking-tight text-foreground">
                        {response.summary.respondents_count}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-4 lg:items-center lg:justify-center">
                    <div className="space-y-1">
                      <span className="text-sm font-medium text-muted-foreground">
                        Evaluation Source
                      </span>
                      <ResultsSegmentedControl
                        label="Evaluation Source"
                        value={reportState.evaluatorSource}
                        options={evaluatorSourceOptions}
                        onChange={(evaluatorSource) =>
                          setReportState((current) => ({
                            ...current,
                            evaluatorSource,
                            sectionPage: 0,
                          }))
                        }
                      />
                    </div>
                  </div>

                  <div className="flex w-full justify-start lg:w-auto lg:justify-end">
                    <ResultsSegmentedControl
                      label="Evaluation Scope"
                      value={reportState.scope}
                      options={[
                        { value: 'university', label: 'University' },
                        { value: 'department', label: 'Department' },
                      ]}
                      onChange={(scope) =>
                        setReportState((current) => ({
                          ...current,
                          scope,
                          evaluatorSource:
                            scope === 'university' ? 'combined' : current.evaluatorSource,
                          sectionPage: 0,
                        }))
                      }
                    />
                  </div>
                </div>
              </section>

              <div className="mt-4">
                <ResultsLegendCard
                  expanded={reportState.legendExpanded}
                  onToggle={() =>
                    setReportState((current) => ({
                      ...current,
                      legendExpanded: !current.legendExpanded,
                    }))
                  }
                />
              </div>

              <div className="mt-6">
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
                />
              </div>

              <div className="mt-6">
                <ResultsTemplateSummaryFooter summary={response.summary} />
              </div>
            </>
          ) : null}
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
