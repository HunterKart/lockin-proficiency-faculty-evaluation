import { useDeferredValue, useEffect, useState, type JSX } from 'react'

import { ArrowLeft, Eye, Search } from 'lucide-react'

import type { AnalysisResultUiEvaluatorSource } from '@/api/evaluations/analysis'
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

type FacultyDirectoryRole = 'department_head' | 'university_admin'
type ViewMode = 'directory' | 'detail'

type DetailFilters = {
  academicYearId: string
  semesterId: string
  periodId: string
  evaluationSource: AnalysisResultUiEvaluatorSource
  subjectId: string
}

const DEFAULT_PAGE_SIZE = 5
const OVERALL_SUBJECT_VALUE = 'overall'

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
    academicYearId: '',
    semesterId: '',
    periodId: '',
    evaluationSource: 'combined',
    subjectId: OVERALL_SUBJECT_VALUE,
  }
}

function shallowEqualFilters(left: DetailFilters, right: DetailFilters): boolean {
  return (
    left.academicYearId === right.academicYearId &&
    left.semesterId === right.semesterId &&
    left.periodId === right.periodId &&
    left.evaluationSource === right.evaluationSource &&
    left.subjectId === right.subjectId
  )
}

export default function FacultyDirectoryScreen({
  role,
}: {
  role: FacultyDirectoryRole
}): JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('directory')
  const [selectedFacultyUserId, setSelectedFacultyUserId] = useState<number | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [legendExpanded, setLegendExpanded] = useState(true)
  const [detailFilters, setDetailFilters] = useState<DetailFilters>(createDefaultDetailFilters())

  const deferredSearch = useDeferredValue(search)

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
  }, [deferredSearch, pageSize])

  const listQuery = useFacultyDirectoryList({
    search: deferredSearch.length > 0 ? deferredSearch : undefined,
    page,
    page_size: pageSize,
  })

  const detailQuery = useFacultyDirectoryDetail(selectedFacultyUserId, {
    academic_year_id:
      detailFilters.academicYearId.length > 0 ? Number(detailFilters.academicYearId) : undefined,
    semester_id: detailFilters.semesterId.length > 0 ? Number(detailFilters.semesterId) : undefined,
    period_id: detailFilters.periodId.length > 0 ? Number(detailFilters.periodId) : undefined,
    evaluation_source: toAnalysisApiEvaluatorSource(detailFilters.evaluationSource),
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
    const periodIds = new Set(periodOptions.map((item) => String(item.period_id)))
    const fallbackPeriodId =
      detail.default_values.period_id != null ? String(detail.default_values.period_id) : ''
    if (!nextFilters.periodId || !periodIds.has(nextFilters.periodId)) {
      nextFilters.periodId = fallbackPeriodId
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

  function openFacultyDetail(facultyUserId: number): void {
    setSelectedFacultyUserId(facultyUserId)
    setDetailFilters(createDefaultDetailFilters())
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

    generateReportContext.mutate(
      {
        academic_year_id:
          detailFilters.academicYearId.length > 0
            ? Number(detailFilters.academicYearId)
            : undefined,
        semester_id:
          detailFilters.semesterId.length > 0 ? Number(detailFilters.semesterId) : undefined,
        period_id: detailFilters.periodId.length > 0 ? Number(detailFilters.periodId) : undefined,
        evaluation_source: toAnalysisApiEvaluatorSource(detailFilters.evaluationSource),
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

    return (
      <section className="space-y-6 pb-8">
        <PageSectionIntro
          eyebrow="Evaluation Analytics"
          title="Faculty Directory"
          description="Browse faculty members and open their latest evaluation report using live backend data."
        />

        <section className="rounded-xl border border-border bg-background px-4 py-4 shadow-sm">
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
                      {deferredSearch.length > 0
                        ? 'No faculty matched the current search.'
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
        value: String(item.period_id),
        label: item.assessment_period_label,
      }))
    const subjectOptions: SelectFieldOption[] = [
      { value: OVERALL_SUBJECT_VALUE, label: 'Overall' },
      ...detail.filter_options.subjects.map((item) => ({
        value: String(item.subject_id),
        label: item.subject_code || item.subject_name,
      })),
    ]
    const canShowSubject = isSubjectVisible(detailFilters.evaluationSource)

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
            action={<ResultsRespondentsMeta count={detail.respondent_count} />}
          />

          {detail.faculty_info.department_name ? (
            <div className="mt-4 border-t border-border pt-4">
              <p className="text-sm text-muted-foreground">{detail.faculty_info.department_name}</p>
            </div>
          ) : null}

          <ResultsReportControls>
            <SelectField
              id={`${role}-faculty-directory-source`}
              label="Evaluation Source"
              value={detailFilters.evaluationSource}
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
              options={ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS}
              placeholder="Select Evaluation Source"
              containerClassName="w-full sm:w-[15rem]"
            />
            <SelectField
              id={`${role}-faculty-directory-academic-year`}
              label="Academic Year"
              value={detailFilters.academicYearId}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  academicYearId: value,
                  semesterId: '',
                  periodId: '',
                  subjectId: OVERALL_SUBJECT_VALUE,
                }))
              }
              options={academicYearOptions}
              placeholder="Select Academic Year"
              containerClassName="w-full sm:w-[14rem]"
            />
            <SelectField
              id={`${role}-faculty-directory-semester`}
              label="Semester"
              value={detailFilters.semesterId}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  semesterId: value,
                  periodId: '',
                  subjectId: OVERALL_SUBJECT_VALUE,
                }))
              }
              options={semesterOptions}
              placeholder="Select Semester"
              containerClassName="w-full sm:w-[14rem]"
            />
            <SelectField
              id={`${role}-faculty-directory-period`}
              label="Period"
              value={detailFilters.periodId}
              onValueChange={(value) =>
                setDetailFilters((current) => ({
                  ...current,
                  periodId: value,
                  subjectId: OVERALL_SUBJECT_VALUE,
                }))
              }
              options={periodOptions}
              placeholder="Select Period"
              containerClassName="w-full sm:w-[12rem]"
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
                containerClassName="w-full sm:w-[14rem]"
              />
            ) : null}
            <Button
              type="button"
              onClick={handleGenerateReport}
              disabled={generateReportContext.isPending || detailQuery.isFetching}
              className="h-11 rounded-lg px-5"
            >
              {generateReportContext.isPending ? 'Generating...' : 'Generate Report'}
            </Button>
          </ResultsReportControls>

          {generateReportContext.isError ? (
            <div className="mt-4">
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
                  pageIndex={0}
                  onPageChange={() => {}}
                  overallQualitativeScore={detail.report.summary.qualitative_score}
                />
              </div>
              <div className="mt-6">
                <ResultsTemplateSummaryFooter summary={detail.report.summary} />
              </div>
            </>
          )}
        </section>
      </div>
    )
  }

  return viewMode === 'detail' ? renderDetail() : renderDirectory()
}
