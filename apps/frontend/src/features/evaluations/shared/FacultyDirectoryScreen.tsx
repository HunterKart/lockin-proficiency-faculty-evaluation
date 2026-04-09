import { useDeferredValue, useEffect, useState, type JSX } from 'react'

import { useQueryClient } from '@tanstack/react-query'

import { ArrowLeft, Eye, Search } from 'lucide-react'

import type { AnalysisResultUiEvaluatorSource } from '@/api/evaluations/analysis'
import type {
  FacultyDirectoryDetailResponse,
  FacultyDirectoryListPeriod,
  FacultyDirectoryScopeOption,
} from '@/api/evaluations/faculty-directory'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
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
  academicYearLabel: string
  semesterLabel: string
  periodScopeId: string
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
    academicYearLabel: '',
    semesterLabel: '',
    periodScopeId: '',
    evaluationSource: 'combined',
    subjectId: OVERALL_SUBJECT_VALUE,
  }
}

function shallowEqualFilters(left: DetailFilters, right: DetailFilters): boolean {
  return (
    left.academicYearLabel === right.academicYearLabel &&
    left.semesterLabel === right.semesterLabel &&
    left.periodScopeId === right.periodScopeId &&
    left.evaluationSource === right.evaluationSource &&
    left.subjectId === right.subjectId
  )
}

function scopeRollupLabel(scopeLevel: FacultyDirectoryScopeOption['scope_level']): string {
  if (scopeLevel === 'academic_year') {
    return 'Academic Year Rollup'
  }
  if (scopeLevel === 'semester') {
    return 'Semester Rollup'
  }
  return 'Period'
}

function formatFacultyDirectoryScopeLabel(period: FacultyDirectoryListPeriod): string {
  if (period.scope_label) {
    return period.scope_label
  }
  return [period.academic_year_label, period.semester_label, period.assessment_period_label]
    .filter(Boolean)
    .join(' • ')
}

function getFacultyDirectoryScopeOptions(
  detail: FacultyDirectoryDetailResponse | undefined,
): FacultyDirectoryScopeOption[] {
  if (!detail) {
    return []
  }
  if (detail.filter_options.scopes && detail.filter_options.scopes.length > 0) {
    return detail.filter_options.scopes
  }

  const academicYearsById = new Map<number | null, string>(
    detail.filter_options.academic_years.map((item) => [item.id, item.label] as const),
  )
  const scopes: FacultyDirectoryScopeOption[] = []

  detail.filter_options.periods.forEach((item): void => {
    const scopeLabel = [item.academic_year_label, item.semester_label, item.assessment_period_label]
      .filter(Boolean)
      .join(' • ')
    scopes.push({
      scope_id: item.scope_id ?? item.period_id,
      scope_level: 'period',
      scope_label: scopeLabel,
      period_id: item.period_id,
      run_id: null,
      period_label: scopeLabel,
      school_year_label: item.academic_year_label,
      semester: item.semester_label,
      assessment_period: item.assessment_period,
      assessment_period_label: item.assessment_period_label,
      run_status: null,
      details_available: true,
      details_unavailable_reason: null,
      academic_year_id: item.academic_year_id,
      semester_id: item.semester_id,
    })
  })

  detail.filter_options.semesters.forEach((item): void => {
    const schoolYearLabel = academicYearsById.get(item.academic_year_id) ?? ''
    const scopeLabel = [schoolYearLabel, item.label].filter(Boolean).join(' • ')
    scopes.push({
      scope_id: item.scope_id ?? item.id,
      scope_level: 'semester',
      scope_label: scopeLabel,
      period_id: null,
      run_id: null,
      period_label: scopeLabel,
      school_year_label: schoolYearLabel,
      semester: item.label,
      assessment_period: null,
      assessment_period_label: null,
      run_status: null,
      details_available: false,
      details_unavailable_reason: null,
      academic_year_id: item.academic_year_id,
      semester_id: item.id,
    })
  })

  detail.filter_options.academic_years.forEach((item): void => {
    scopes.push({
      scope_id: item.scope_id ?? item.id,
      scope_level: 'academic_year',
      scope_label: item.label,
      period_id: null,
      run_id: null,
      period_label: item.label,
      school_year_label: item.label,
      semester: null,
      assessment_period: null,
      assessment_period_label: null,
      run_status: null,
      details_available: false,
      details_unavailable_reason: null,
      academic_year_id: item.id,
      semester_id: null,
    })
  })

  return scopes
}

function resolveSelectedScopeOption(
  scopes: FacultyDirectoryScopeOption[],
  filters: DetailFilters,
): FacultyDirectoryScopeOption | null {
  if (filters.periodScopeId.length > 0) {
    return scopes.find((scope) => String(scope.scope_id) === filters.periodScopeId) ?? null
  }
  if (filters.semesterLabel.length > 0) {
    return (
      scopes.find(
        (scope) =>
          scope.scope_level === 'semester' &&
          scope.school_year_label === filters.academicYearLabel &&
          scope.semester === filters.semesterLabel,
      ) ?? null
    )
  }
  if (filters.academicYearLabel.length > 0) {
    return (
      scopes.find(
        (scope) =>
          scope.scope_level === 'academic_year' &&
          scope.school_year_label === filters.academicYearLabel,
      ) ?? null
    )
  }
  return null
}

function areScopeOptionsEqual(
  left: FacultyDirectoryScopeOption[],
  right: FacultyDirectoryScopeOption[],
): boolean {
  if (left.length !== right.length) {
    return false
  }

  return left.every((item, index) => {
    const other = right[index]
    return (
      item.scope_id === other.scope_id &&
      item.scope_level === other.scope_level &&
      item.scope_label === other.scope_label &&
      item.period_id === other.period_id &&
      item.school_year_label === other.school_year_label &&
      item.semester === other.semester &&
      item.assessment_period === other.assessment_period &&
      item.details_available === other.details_available &&
      item.details_unavailable_reason === other.details_unavailable_reason &&
      item.academic_year_id === other.academic_year_id &&
      item.semester_id === other.semester_id
    )
  })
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
  const [availableScopes, setAvailableScopes] = useState<FacultyDirectoryScopeOption[]>([])

  const deferredSearch = useDeferredValue(search)
  const session = queryClient.getQueryData<SessionResponse>(SESSION_QUERY_KEY)
  const isDepartmentHeadSelfDetail =
    role === 'department_head' &&
    session?.userId != null &&
    selectedFacultyUserId === session.userId
  const effectiveEvaluationSource = isDepartmentHeadSelfDetail
    ? 'students'
    : detailFilters.evaluationSource
  const selectedScope = resolveSelectedScopeOption(availableScopes, detailFilters)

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
    scope_id: selectedScope?.scope_id ?? undefined,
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

    const scopes = getFacultyDirectoryScopeOptions(detail)
    if (!areScopeOptionsEqual(availableScopes, scopes)) {
      setAvailableScopes(scopes)
    }
    const fallbackScope =
      (detail.default_values.scope_id != null
        ? scopes.find((item) => item.scope_id === detail.default_values.scope_id)
        : null) ??
      (detail.default_values.period_id != null
        ? scopes.find((item) => item.period_id === detail.default_values.period_id)
        : null) ??
      (detail.default_values.semester_id != null
        ? scopes.find(
            (item) =>
              item.scope_level === 'semester' &&
              item.semester_id === detail.default_values.semester_id,
          )
        : null) ??
      (detail.default_values.academic_year_id != null
        ? scopes.find(
            (item) =>
              item.scope_level === 'academic_year' &&
              item.academic_year_id === detail.default_values.academic_year_id,
          )
        : null) ??
      (detail.report.period.scope_id != null
        ? scopes.find((item) => item.scope_id === detail.report.period.scope_id)
        : null) ??
      (detail.report.period.period_id != null
        ? scopes.find((item) => item.period_id === detail.report.period.period_id)
        : null) ??
      null
    const nextFilters = { ...detailFilters }
    const academicYearLabels = new Set(scopes.map((item) => item.school_year_label ?? ''))
    const fallbackAcademicYearLabel =
      fallbackScope?.school_year_label ??
      detail.report.period.school_year_label ??
      scopes[0]?.school_year_label ??
      ''
    if (!nextFilters.academicYearLabel || !academicYearLabels.has(nextFilters.academicYearLabel)) {
      nextFilters.academicYearLabel = fallbackAcademicYearLabel
    }

    const semesterOptions = scopes.filter(
      (item) =>
        item.scope_level === 'semester' &&
        (nextFilters.academicYearLabel.length === 0 ||
          item.school_year_label === nextFilters.academicYearLabel),
    )
    const semesterLabels = new Set(semesterOptions.map((item) => item.semester ?? ''))
    const fallbackSemesterLabel =
      fallbackScope == null || fallbackScope.scope_level === 'academic_year'
        ? ''
        : (fallbackScope.semester ?? detail.report.period.semester ?? '')
    if (nextFilters.semesterLabel.length > 0 && !semesterLabels.has(nextFilters.semesterLabel)) {
      nextFilters.semesterLabel = fallbackSemesterLabel
    }
    if (!nextFilters.semesterLabel && fallbackSemesterLabel) {
      nextFilters.semesterLabel = fallbackSemesterLabel
    }

    const periodOptions = scopes.filter(
      (item) =>
        item.scope_level === 'period' &&
        (nextFilters.academicYearLabel.length === 0 ||
          item.school_year_label === nextFilters.academicYearLabel) &&
        (nextFilters.semesterLabel.length === 0 || item.semester === nextFilters.semesterLabel),
    )
    const periodScopeIds = new Set(periodOptions.map((item) => String(item.scope_id)))
    const fallbackPeriodScopeId =
      fallbackScope?.scope_level === 'period' && fallbackScope.scope_id != null
        ? String(fallbackScope.scope_id)
        : ''
    if (nextFilters.periodScopeId.length > 0 && !periodScopeIds.has(nextFilters.periodScopeId)) {
      nextFilters.periodScopeId = fallbackPeriodScopeId
    }
    if (!nextFilters.periodScopeId && fallbackPeriodScopeId) {
      nextFilters.periodScopeId = fallbackPeriodScopeId
    }

    if (!isSubjectVisible(nextFilters.evaluationSource)) {
      nextFilters.subjectId = OVERALL_SUBJECT_VALUE
    } else {
      const subjectIds = new Set(
        detail.report.subject_options.map((item) => String(item.subject_id)),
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
  }, [availableScopes, detailFilters, detailQuery.data])

  useEffect(() => {
    setDetailSectionPage(0)
  }, [
    selectedFacultyUserId,
    detailFilters.academicYearLabel,
    detailFilters.semesterLabel,
    detailFilters.periodScopeId,
    detailFilters.evaluationSource,
    detailFilters.subjectId,
  ])

  function openFacultyDetail(facultyUserId: number): void {
    setSelectedFacultyUserId(facultyUserId)
    setAvailableScopes([])
    setDetailFilters(createDefaultDetailFilters())
    setDetailSectionPage(0)
    setLegendExpanded(true)
    setViewMode('detail')
  }

  function handleBackToDirectory(): void {
    setViewMode('directory')
  }

  function handleGenerateReport(): void {
    if (selectedFacultyUserId == null || selectedScope == null) {
      return
    }

    generateReportContext.mutate(
      {
        scope_id: selectedScope.scope_id ?? undefined,
        scope_level: selectedScope.scope_level ?? undefined,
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
                  <TableHead className="px-5 py-4 text-primary">Latest Evaluation Scope</TableHead>
                  <TableHead className="px-5 py-4 text-right text-primary">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listQuery.isPending ? (
                  <TableRow>
                    <TableCell colSpan={columnCount} className="px-5 py-10">
                      <AnalysisLoadingState label="Loading faculty directory." />
                    </TableCell>
                  </TableRow>
                ) : listQuery.isError ? (
                  <TableRow>
                    <TableCell colSpan={columnCount} className="px-5 py-10">
                      <AnalysisSurfaceState
                        title="We couldn’t load the faculty directory"
                        description={resolveAnalysisErrorMessage(
                          listQuery.error,
                          'Try again after confirming the faculty-directory API is reachable.',
                        )}
                        tone="error"
                      />
                    </TableCell>
                  </TableRow>
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={columnCount}
                      className="px-5 py-12 text-center text-sm text-muted-foreground"
                    >
                      {hasActiveDirectoryFilters
                        ? 'No faculty matched the current filters.'
                        : 'No faculty directory entries are available yet.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item) => (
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
                              {formatFacultyDirectoryScopeLabel(item.latest_evaluation_period)}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {item.latest_evaluation_period.assessment_period_label ??
                                scopeRollupLabel(item.latest_evaluation_period.scope_level)}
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
                  ))
                )}
              </TableBody>
            </Table>
          </div>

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
        </section>
      </section>
    )
  }

  function renderDetail(): JSX.Element {
    const detail = detailQuery.data

    if (detailQuery.isPending && !detail) {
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
      return renderDirectory()
    }

    const scopeOptions = getFacultyDirectoryScopeOptions(detail)
    const academicYearOptions: SelectFieldOption[] = Array.from(
      new Set(scopeOptions.map((item) => item.school_year_label ?? '').filter(Boolean)),
    ).map((label) => ({
      value: label,
      label,
    }))
    const semesterOptions: SelectFieldOption[] = Array.from(
      new Set(
        scopeOptions
          .filter(
            (item) =>
              item.scope_level === 'semester' &&
              (detailFilters.academicYearLabel.length === 0 ||
                item.school_year_label === detailFilters.academicYearLabel),
          )
          .map((item) => item.semester ?? '')
          .filter(Boolean),
      ),
    ).map((label) => ({
      value: label,
      label,
    }))
    const periodOptions: SelectFieldOption[] = scopeOptions
      .filter(
        (item) =>
          item.scope_level === 'period' &&
          (detailFilters.academicYearLabel.length === 0 ||
            item.school_year_label === detailFilters.academicYearLabel) &&
          (detailFilters.semesterLabel.length === 0 ||
            item.semester === detailFilters.semesterLabel),
      )
      .map((item) => ({
        value: String(item.scope_id),
        label: item.assessment_period_label ?? item.scope_label ?? 'Period',
      }))
    const subjectOptions: SelectFieldOption[] = [
      { value: OVERALL_SUBJECT_VALUE, label: 'Overall' },
      ...detail.report.subject_options.map((item) => ({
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
    const detailUnavailable = detail.report.period.details_available === false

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
              value={detailFilters.academicYearLabel}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  academicYearLabel: value,
                  semesterLabel: '',
                  periodScopeId: '',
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
              value={detailFilters.semesterLabel}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  semesterLabel: value,
                  periodScopeId: '',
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
              value={detailFilters.periodScopeId}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  periodScopeId: value,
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
          ) : detailUnavailable ? (
            <>
              <div className="mt-8">
                <AnalysisSurfaceState
                  title="Template-based detail is unavailable for this scope"
                  description={
                    detail.report.period.details_unavailable_reason ??
                    'This rollup can only show summary metrics because its contributing evaluation forms do not share one compatible template.'
                  }
                />
              </div>
              <div className="mt-6">
                <ResultsTemplateSummaryFooter summary={detail.report.summary} />
              </div>
            </>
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
              disabled={
                generateReportContext.isPending ||
                detailQuery.isFetching ||
                detailUnavailable ||
                selectedScope == null
              }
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
