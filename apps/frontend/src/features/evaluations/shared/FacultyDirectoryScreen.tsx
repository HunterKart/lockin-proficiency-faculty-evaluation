import { useDeferredValue, useEffect, useState, type JSX } from 'react'

import { useQueryClient } from '@tanstack/react-query'

import { ArrowLeft, Eye, Search } from 'lucide-react'

import type { AnalysisResultUiEvaluatorSource } from '@/api/evaluations/analysis'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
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
  resolveAnalysisErrorMessage,
  toAnalysisApiEvaluatorSource,
  toAnalysisUiEvaluatorSource,
} from '@/features/evaluations/shared/analysis-contract'
import {
  ResultsLegendCard,
  ResultsReportControls,
  ResultsReportHeader,
  ResultsRespondentsMeta,
  ResultsTemplateSections,
  ResultsTemplateSummaryFooter,
} from '@/features/evaluations/shared/evaluation-results-components'
import {
  formatNormalizedResultsScore,
  formatResultsOverviewTerm,
} from '@/features/evaluations/shared/evaluation-results-utils'
import {
  useFacultyDirectoryDetail,
  useFacultyDirectoryList,
  useGenerateFacultyDirectoryReportContext,
} from '@/hooks/useFacultyDirectory'
import { SESSION_QUERY_KEY, type SessionResponse } from '@/api/auth'

type FacultyDirectoryRole = 'department_head' | 'university_admin'
type ViewMode = 'directory' | 'detail'

type DetailFilters = {
  timeframeId: string
  academicYearId: string
  semesterId: string
  periodId: string
  evaluationSource: AnalysisResultUiEvaluatorSource
  subjectId: string
}

const DEFAULT_PAGE_SIZE = 5
const OVERALL_SUBJECT_VALUE = 'overall'
const ALL_DEPARTMENTS_VALUE = 'all_departments'

function isSubjectVisible(source: AnalysisResultUiEvaluatorSource): boolean {
  return source !== 'dept_head'
}

function navigateToRedirectUrl(url: string): void {
  if (typeof window === 'undefined') {
    return
  }

  const nextUrl = new URL(url, window.location.href)
  window.history.pushState(
    window.history.state,
    '',
    `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`,
  )
  window.dispatchEvent(new PopStateEvent('popstate'))
}

function createDefaultDetailFilters(): DetailFilters {
  return {
    timeframeId: '',
    academicYearId: '',
    semesterId: '',
    periodId: '',
    evaluationSource: 'combined',
    subjectId: OVERALL_SUBJECT_VALUE,
  }
}

function shallowEqualFilters(left: DetailFilters, right: DetailFilters): boolean {
  return (
    left.timeframeId === right.timeframeId &&
    left.academicYearId === right.academicYearId &&
    left.semesterId === right.semesterId &&
    left.periodId === right.periodId &&
    left.evaluationSource === right.evaluationSource &&
    left.subjectId === right.subjectId
  )
}

function getDirectoryPeriodValue(option: {
  timeframe_id: number
  period_id: number | null
}): string {
  return String(option.timeframe_id)
}

export default function FacultyDirectoryScreen({
  role,
}: {
  role: FacultyDirectoryRole
}): JSX.Element {
  const queryClient = useQueryClient()
  const [viewMode, setViewMode] = useState<ViewMode>('directory')
  const [selectedFacultyUserId, setSelectedFacultyUserId] = useState<number | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [departmentId, setDepartmentId] = useState(ALL_DEPARTMENTS_VALUE)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [legendExpanded, setLegendExpanded] = useState(true)
  const [detailSectionPage, setDetailSectionPage] = useState(0)
  const [detailFilters, setDetailFilters] = useState<DetailFilters>(createDefaultDetailFilters())

  const deferredSearch = useDeferredValue(search)
  const session = queryClient.getQueryData<SessionResponse>(SESSION_QUERY_KEY)
  const isDepartmentHeadSelfDetail =
    role === 'department_head' &&
    session?.userId != null &&
    selectedFacultyUserId === session.userId
  const effectiveEvaluationSource = isDepartmentHeadSelfDetail
    ? 'students'
    : detailFilters.evaluationSource

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setSearch(searchInput.trim())
    }, 260)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [searchInput])

  useEffect(() => {
    setPage(1)
  }, [deferredSearch, departmentId, pageSize])

  const listQuery = useFacultyDirectoryList({
    search: deferredSearch.length > 0 ? deferredSearch : undefined,
    department_id:
      role === 'university_admin' && departmentId !== ALL_DEPARTMENTS_VALUE
        ? Number(departmentId)
        : undefined,
    page,
    page_size: pageSize,
  })

  const detailQuery = useFacultyDirectoryDetail(selectedFacultyUserId, {
    timeframe_id:
      detailFilters.timeframeId.length > 0 ? Number(detailFilters.timeframeId) : undefined,
    academic_year_id:
      detailFilters.academicYearId.length > 0 ? Number(detailFilters.academicYearId) : undefined,
    semester_id: detailFilters.semesterId.length > 0 ? Number(detailFilters.semesterId) : undefined,
    period_id: detailFilters.periodId.length > 0 ? Number(detailFilters.periodId) : undefined,
    evaluation_source: toAnalysisApiEvaluatorSource(effectiveEvaluationSource),
    subject_id:
      detailFilters.subjectId.length > 0 && detailFilters.subjectId !== OVERALL_SUBJECT_VALUE
        ? Number(detailFilters.subjectId)
        : undefined,
  })
  const generateReportContext = useGenerateFacultyDirectoryReportContext(selectedFacultyUserId)

  useEffect(() => {
    const detail = detailQuery.data
    if (!detail) {
      return
    }

    const nextFilters = { ...detailFilters }
    const academicYearIds = new Set(
      detail.filter_options.academic_years.map((item) => String(item.id)),
    )
    const fallbackAcademicYearId =
      detail.default_values.academic_year_id != null
        ? String(detail.default_values.academic_year_id)
        : ''
    if (!nextFilters.academicYearId || !academicYearIds.has(nextFilters.academicYearId)) {
      nextFilters.academicYearId = fallbackAcademicYearId
    }

    const semesterOptions = detail.filter_options.semesters.filter(
      (item) =>
        nextFilters.academicYearId.length === 0 ||
        String(item.academic_year_id) === nextFilters.academicYearId,
    )
    const semesterIds = new Set(semesterOptions.map((item) => String(item.id)))
    const fallbackSemesterId =
      detail.default_values.semester_id != null ? String(detail.default_values.semester_id) : ''
    if (!nextFilters.semesterId || !semesterIds.has(nextFilters.semesterId)) {
      nextFilters.semesterId = fallbackSemesterId
    }

    const periodOptions = detail.filter_options.periods.filter(
      (item) =>
        (nextFilters.academicYearId.length === 0 ||
          String(item.academic_year_id) === nextFilters.academicYearId) &&
        (nextFilters.semesterId.length === 0 ||
          String(item.semester_id) === nextFilters.semesterId),
    )
    const periodIds = new Set(periodOptions.map((item) => getDirectoryPeriodValue(item)))
    const fallbackPeriodId =
      detail.default_values.timeframe_id != null ? String(detail.default_values.timeframe_id) : ''
    if (!nextFilters.periodId || !periodIds.has(nextFilters.periodId)) {
      nextFilters.periodId = fallbackPeriodId
    }
    nextFilters.timeframeId = nextFilters.periodId

    const validSourceValues = new Set(
      detail.filter_options.evaluation_sources.map((source) => toAnalysisUiEvaluatorSource(source)),
    )
    const fallbackEvaluationSource = validSourceValues.has(
      toAnalysisUiEvaluatorSource(detail.default_values.evaluation_source),
    )
      ? toAnalysisUiEvaluatorSource(detail.default_values.evaluation_source)
      : (Array.from(validSourceValues)[0] as AnalysisResultUiEvaluatorSource | undefined)
    if (!validSourceValues.has(nextFilters.evaluationSource) && fallbackEvaluationSource) {
      nextFilters.evaluationSource = fallbackEvaluationSource
    }

    if (!isSubjectVisible(nextFilters.evaluationSource)) {
      nextFilters.subjectId = OVERALL_SUBJECT_VALUE
    } else {
      const subjectIds = new Set(
        detail.filter_options.subjects.map((item) => String(item.subject_id)),
      )
      const fallbackSubjectId =
        detail.report.selected_subject_id != null
          ? String(detail.report.selected_subject_id)
          : OVERALL_SUBJECT_VALUE
      if (
        nextFilters.subjectId !== OVERALL_SUBJECT_VALUE &&
        !subjectIds.has(nextFilters.subjectId)
      ) {
        nextFilters.subjectId = fallbackSubjectId
      }
      if (!nextFilters.subjectId) {
        nextFilters.subjectId = fallbackSubjectId
      }
    }

    if (!shallowEqualFilters(detailFilters, nextFilters)) {
      setDetailFilters(nextFilters)
    }
  }, [detailFilters, detailQuery.data])

  useEffect(() => {
    setDetailSectionPage(0)
  }, [
    selectedFacultyUserId,
    detailFilters.timeframeId,
    detailFilters.academicYearId,
    detailFilters.semesterId,
    detailFilters.periodId,
    detailFilters.evaluationSource,
    detailFilters.subjectId,
  ])

  function openFacultyDetail(facultyUserId: number): void {
    setSelectedFacultyUserId(facultyUserId)
    setDetailFilters(createDefaultDetailFilters())
    setDetailSectionPage(0)
    setLegendExpanded(true)
    setViewMode('detail')
  }

  function handleBackToDirectory(): void {
    setViewMode('directory')
  }

  function handleGenerateReport(): void {
    if (selectedFacultyUserId == null) {
      return
    }
    if (detailQuery.data?.report.empty_state.is_empty) {
      return
    }

    generateReportContext.mutate(
      {
        academic_year_id:
          detailFilters.academicYearId.length > 0
            ? Number(detailFilters.academicYearId)
            : undefined,
        timeframe_id:
          detailFilters.timeframeId.length > 0 ? Number(detailFilters.timeframeId) : undefined,
        semester_id:
          detailFilters.semesterId.length > 0 ? Number(detailFilters.semesterId) : undefined,
        period_id: detailFilters.periodId.length > 0 ? Number(detailFilters.periodId) : undefined,
        evaluation_source: toAnalysisApiEvaluatorSource(effectiveEvaluationSource),
        subject_id:
          detailFilters.subjectId.length > 0 && detailFilters.subjectId !== OVERALL_SUBJECT_VALUE
            ? Number(detailFilters.subjectId)
            : undefined,
      },
      {
        onSuccess: (response) => {
          navigateToRedirectUrl(response.redirect_url_to_reports_center_step_3)
        },
      },
    )
  }

  function renderDirectory(): JSX.Element {
    const pagination: TablePaginationState = {
      page: listQuery.data?.pagination.page ?? page,
      pageSize: listQuery.data?.pagination.page_size ?? pageSize,
      totalItems: listQuery.data?.pagination.total_items ?? 0,
      totalPages: listQuery.data?.pagination.total_pages ?? 0,
    }
    const items = listQuery.data?.items ?? []
    const listLoading = listQuery.isPending || listQuery.isFetching
    const columnCount = role === 'university_admin' ? 6 : 5
    const availableDepartments = listQuery.data?.available_departments ?? []
    const departmentOptions: SelectFieldOption[] = [
      { value: ALL_DEPARTMENTS_VALUE, label: 'All departments' },
      ...availableDepartments.map((department) => ({
        value: String(department.department_id),
        label: department.department_name,
      })),
    ]
    const hasActiveDirectoryFilters =
      deferredSearch.length > 0 ||
      (role === 'university_admin' && departmentId !== ALL_DEPARTMENTS_VALUE)

    return (
      <section className="space-y-6 pb-8">
        <PageSectionIntro
          eyebrow="Evaluation Analytics"
          title="Faculty Directory"
          description="Browse faculty members and open their latest evaluation report using live backend data."
        />

        <section className="rounded-xl border border-border bg-background px-4 py-4 shadow-sm">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="relative w-full min-[1280px]:max-w-[24rem]">
              <label htmlFor={`${role}-faculty-directory-search`} className="sr-only">
                Search faculty directory
              </label>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={`${role}-faculty-directory-search`}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search teacher's name..."
                className="h-11 rounded-xl pl-10"
              />
            </div>

            {role === 'university_admin' ? (
              <SelectField
                id={`${role}-faculty-directory-department`}
                label="Department"
                value={departmentId}
                onValueChange={setDepartmentId}
                options={departmentOptions}
                className="xl:flex xl:items-center xl:gap-3 xl:space-y-0"
                labelClassName="xl:whitespace-nowrap"
                triggerClassName="h-11 min-w-[16rem] rounded-xl"
                containerClassName="w-full xl:w-auto"
              />
            ) : null}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          <div className="overflow-x-auto">
            <Table className={role === 'university_admin' ? 'min-w-[980px]' : 'min-w-[820px]'}>
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-5 py-4 text-primary">Faculty ID</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Full Name</TableHead>
                  {role === 'university_admin' ? (
                    <TableHead className="px-5 py-4 text-primary">Department</TableHead>
                  ) : null}
                  <TableHead className="px-5 py-4 text-primary">Latest Evaluation Score</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Latest Evaluation Period</TableHead>
                  <TableHead className="px-5 py-4 text-right text-primary">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listLoading ? (
                  <PageTableMessageRow colSpan={columnCount} pageSize={pagination.pageSize}>
                    <AnalysisLoadingState label="Loading faculty directory." />
                  </PageTableMessageRow>
                ) : listQuery.isError ? (
                  <PageTableMessageRow colSpan={columnCount} pageSize={pagination.pageSize}>
                    <AnalysisSurfaceState
                      title="We couldn’t load the faculty directory"
                      description={resolveAnalysisErrorMessage(
                        listQuery.error,
                        'Try again after confirming the faculty-directory API is reachable.',
                      )}
                      tone="error"
                    />
                  </PageTableMessageRow>
                ) : items.length === 0 ? (
                  <PageTableMessageRow colSpan={columnCount} pageSize={pagination.pageSize}>
                    <div className="text-center text-sm text-muted-foreground">
                      {hasActiveDirectoryFilters
                        ? 'No faculty matched the current filters.'
                        : 'No faculty directory entries are available yet.'}
                    </div>
                  </PageTableMessageRow>
                ) : (
                  <>
                    {items.map((item) => (
                      <TableRow key={item.faculty_user_id} className="h-[4.9rem]">
                        <TableCell className="px-5 py-4 text-sm text-foreground">
                          {item.faculty_id}
                        </TableCell>
                        <TableCell className="px-5 py-4 text-base font-semibold text-foreground">
                          {item.full_name}
                        </TableCell>
                        {role === 'university_admin' ? (
                          <TableCell className="px-5 py-4 text-sm text-foreground">
                            {item.department ?? '—'}
                          </TableCell>
                        ) : null}
                        <TableCell className="px-5 py-4 text-sm font-semibold text-foreground">
                          {formatNormalizedResultsScore(item.latest_evaluation_score)}
                        </TableCell>
                        <TableCell className="px-5 py-4">
                          {item.latest_evaluation_period ? (
                            <div className="space-y-0.5">
                              <p className="text-sm font-semibold text-foreground">
                                {item.latest_evaluation_period.academic_year_label} •{' '}
                                {item.latest_evaluation_period.semester_label}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                {item.latest_evaluation_period.assessment_period_label}
                              </p>
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="px-5 py-4 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="View evaluation report"
                            aria-label={`View evaluation results for ${item.full_name}`}
                            onClick={() => openFacultyDetail(item.faculty_user_id)}
                            className="rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
                          >
                            <Eye className="size-5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {PageTableFillerRows({
                      colSpan: columnCount,
                      rowCount: items.length,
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
                onPageChange={setPage}
                onPageSizeChange={(nextPageSize) => {
                  setPageSize(nextPageSize)
                  setPage(1)
                }}
                disabled={items.length === 0}
                isUpdating={searchInput.trim() !== deferredSearch}
                updatingLabel="Refreshing directory"
              />
            </div>
          ) : null}
        </section>
      </section>
    )
  }

  function renderDetail(): JSX.Element {
    const detail = detailQuery.data
    const detailLoading = detailQuery.isPending || detailQuery.isFetching
    const canGenerateReport =
      !!detail &&
      !detail.report.empty_state.is_empty &&
      !generateReportContext.isPending &&
      !detailLoading

    if (detailLoading && !detail) {
      return (
        <section className="space-y-6 pb-8">
          <Button type="button" variant="outline" onClick={handleBackToDirectory} className="w-fit">
            <ArrowLeft className="mr-2 size-4" />
            Back to Faculty Directory
          </Button>
          <AnalysisLoadingState label="Loading the faculty evaluation report." />
        </section>
      )
    }

    if (detailQuery.isError && !detail) {
      return (
        <section className="space-y-6 pb-8">
          <Button type="button" variant="outline" onClick={handleBackToDirectory} className="w-fit">
            <ArrowLeft className="mr-2 size-4" />
            Back to Faculty Directory
          </Button>
          <AnalysisSurfaceState
            title="We couldn’t load the faculty evaluation report"
            description={resolveAnalysisErrorMessage(
              detailQuery.error,
              'Try again after confirming the faculty-directory detail API is reachable.',
            )}
            tone="error"
          />
        </section>
      )
    }

    if (!detail) {
      return (
        <section className="space-y-6 pb-8">
          <Button type="button" variant="outline" onClick={handleBackToDirectory} className="w-fit">
            <ArrowLeft className="mr-2 size-4" />
            Back to Faculty Directory
          </Button>
          <AnalysisSurfaceState
            title="We couldn’t load the faculty evaluation report"
            description="The selected report data is unavailable."
            tone="error"
          />
        </section>
      )
    }

    const academicYearOptions: SelectFieldOption[] = detail.filter_options.academic_years.map(
      (item) => ({
        value: String(item.id),
        label: item.label,
      }),
    )
    const semesterOptions: SelectFieldOption[] = detail.filter_options.semesters
      .filter(
        (item) =>
          detailFilters.academicYearId.length === 0 ||
          String(item.academic_year_id) === detailFilters.academicYearId,
      )
      .map((item) => ({
        value: String(item.id),
        label: item.label,
      }))
    const periodOptions: SelectFieldOption[] = detail.filter_options.periods
      .filter(
        (item) =>
          (detailFilters.academicYearId.length === 0 ||
            String(item.academic_year_id) === detailFilters.academicYearId) &&
          (detailFilters.semesterId.length === 0 ||
            String(item.semester_id) === detailFilters.semesterId),
      )
      .map((item) => ({
        value: getDirectoryPeriodValue(item),
        label: item.assessment_period_label,
      }))
    const subjectOptions: SelectFieldOption[] = [
      { value: OVERALL_SUBJECT_VALUE, label: 'Overall' },
      ...detail.filter_options.subjects.map((item) => ({
        value: String(item.subject_id),
        label: item.subject_code || item.subject_name,
      })),
    ]
    const evaluationSourceOptions: SelectFieldOption[] = isDepartmentHeadSelfDetail
      ? ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS.filter((option) => option.value === 'students')
      : ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS.filter((option) =>
          detail.filter_options.evaluation_sources
            .map((source) => toAnalysisUiEvaluatorSource(source))
            .includes(option.value),
        )
    const canShowSubject = isSubjectVisible(effectiveEvaluationSource)

    return (
      <div className="mx-auto max-w-[1440px] pb-8">
        <section className="mx-auto max-w-[1220px] rounded-[1.75rem] border border-border bg-card px-4 py-6 shadow-sm sm:px-8 sm:py-8">
          <ResultsReportHeader
            universityName={detail.faculty_info.university_name ?? 'University'}
            termLine={formatResultsOverviewTerm(detail.report.period)}
            backButtonLabel="Back to Faculty Directory"
            onBack={handleBackToDirectory}
            identityLabel="Faculty Name"
            identityValue={detail.faculty_info.full_name}
            identitySubtext={detail.faculty_info.department_name ?? undefined}
            action={<ResultsRespondentsMeta count={detail.respondent_count} />}
          />

          <ResultsReportControls contentClassName="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5 xl:items-end">
            <SelectField
              id={`${role}-faculty-directory-source`}
              label="Evaluation Source"
              value={effectiveEvaluationSource}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  evaluationSource: value as AnalysisResultUiEvaluatorSource,
                  subjectId:
                    value === 'dept_head'
                      ? OVERALL_SUBJECT_VALUE
                      : current.subjectId || OVERALL_SUBJECT_VALUE,
                }))
              }
              options={evaluationSourceOptions}
              placeholder="Select Evaluation Source"
              containerClassName="min-w-0 w-full"
              disabled={isDepartmentHeadSelfDetail}
            />
            <SelectField
              id={`${role}-faculty-directory-academic-year`}
              label="Academic Year"
              value={detailFilters.academicYearId}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  academicYearId: value,
                  timeframeId: '',
                  semesterId: '',
                  periodId: '',
                  subjectId: OVERALL_SUBJECT_VALUE,
                }))
              }
              options={academicYearOptions}
              placeholder="Select Academic Year"
              containerClassName="min-w-0 w-full"
            />
            <SelectField
              id={`${role}-faculty-directory-semester`}
              label="Semester"
              value={detailFilters.semesterId}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  timeframeId: '',
                  semesterId: value,
                  periodId: '',
                  subjectId: OVERALL_SUBJECT_VALUE,
                }))
              }
              options={semesterOptions}
              placeholder="Select Semester"
              containerClassName="min-w-0 w-full"
            />
            <SelectField
              id={`${role}-faculty-directory-period`}
              label="Period"
              value={detailFilters.periodId}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  timeframeId: value,
                  periodId: value,
                  subjectId: OVERALL_SUBJECT_VALUE,
                }))
              }
              options={periodOptions}
              placeholder="Select Period"
              containerClassName="min-w-0 w-full"
            />
            {canShowSubject ? (
              <SelectField
                id={`${role}-faculty-directory-subject`}
                label="Subject"
                value={detailFilters.subjectId}
                onValueChange={(value) =>
                  setDetailFilters((current) => ({
                    ...current,
                    subjectId: value,
                  }))
                }
                options={subjectOptions}
                placeholder="Select Subject"
                containerClassName="min-w-0 w-full"
              />
            ) : null}
          </ResultsReportControls>

          <div className="mt-4">
            <ResultsLegendCard
              expanded={legendExpanded}
              onToggle={() => setLegendExpanded((current) => !current)}
            />
          </div>

          {detail.report.empty_state.is_empty ? (
            <div className="mt-8">
              <AnalysisSurfaceState
                title="No detailed report is available for these filters"
                description="Choose another academic year, semester, period, or evaluation source to continue."
              />
            </div>
          ) : (
            <>
              <div className="mt-4">
                <ResultsTemplateSections
                  sections={detail.report.collections.sections}
                  templateMode={detail.report.summary.template_mode}
                  pageIndex={detailSectionPage}
                  onPageChange={setDetailSectionPage}
                  overallQualitativeScore={detail.report.summary.qualitative_score}
                />
              </div>
              <div className="mt-6">
                <ResultsTemplateSummaryFooter summary={detail.report.summary} />
              </div>
            </>
          )}

          {generateReportContext.isError ? (
            <div className="mt-6">
              <AnalysisSurfaceState
                title="We couldn’t hand off this report to Reports Center"
                description={resolveAnalysisErrorMessage(
                  generateReportContext.error,
                  'Try again after confirming the report-context endpoint is reachable.',
                )}
                tone="error"
              />
            </div>
          ) : null}

          <div className="mt-8 flex justify-center border-t border-border pt-6">
            <Button
              type="button"
              onClick={handleGenerateReport}
              disabled={!canGenerateReport}
              className="h-11 rounded-lg px-6"
            >
              {generateReportContext.isPending ? 'Generating...' : 'Generate Report'}
            </Button>
          </div>
        </section>
      </div>
    )
  }

  return viewMode === 'detail' ? renderDetail() : renderDirectory()
}
