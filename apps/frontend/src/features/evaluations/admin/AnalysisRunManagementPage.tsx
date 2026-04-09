import { useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { AlertTriangle, Eye, RefreshCcw, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'

import type {
  AnalysisRunDetail,
  AnalysisRunListItem,
  AnalysisRunStatus,
} from '@/api/evaluations/analysis'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import {
  StatusFilterDropdown,
  type StatusFilterOption,
} from '@/components/common/StatusFilterDropdown'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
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
  AnalysisWarningState,
} from '@/features/evaluations/shared/AnalysisSurfaceState'
import {
  formatAnalysisCount,
  formatAnalysisRunStatus,
  formatAnalysisScoreComposition,
  formatAnalysisTimestamp,
  getAnalysisRunStatusToneClassName,
  resolveAnalysisErrorMessage,
} from '@/features/evaluations/shared/analysis-contract'
import {
  analysisRunDetailQueryOptions,
  analysisRunListQueryOptions,
  useAnalysisRunMutations,
} from '@/hooks/useEvaluationAnalysis'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { cn } from '@/lib/utils'

const DEFAULT_PAGE_SIZE = 5
const ALL_FILTER_VALUE = 'all'

type AnalysisRunAssessmentPeriod = 'midterm' | 'final'

type AnalysisRunRouteSearch = {
  view?: string
  analysisRunSearch?: string
  analysisRunSchoolYear?: string
  analysisRunSemester?: string
  analysisRunAssessmentPeriod?: AnalysisRunAssessmentPeriod
  analysisRunStatus?: AnalysisRunStatus
  analysisRunPage?: string
  analysisRunPageSize?: string
}

const STATUS_OPTIONS: StatusFilterOption<AnalysisRunStatus>[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'completed_partial', label: 'Completed Partial' },
  { value: 'failed', label: 'Failed' },
]

const ASSESSMENT_PERIOD_OPTIONS: StatusFilterOption<AnalysisRunAssessmentPeriod>[] = [
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
]

function parsePositiveInt(value: string | undefined): number | undefined {
  if (!value) {
    return undefined
  }
  const parsed = Number.parseInt(value, 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

function buildPaginationState(
  page: number,
  pageSize: number,
  totalItems: number,
  totalPages: number,
): TablePaginationState {
  return {
    page,
    pageSize,
    totalItems,
    totalPages,
  }
}

function getRunStatusHelperText(
  run: Pick<AnalysisRunListItem, 'status' | 'can_rerun' | 'requires_explicit_escalation'>,
): string | null {
  if (run.requires_explicit_escalation) {
    return 'Escalate before rerunning'
  }
  if (run.status === 'pending') {
    return 'Queued to start'
  }
  if (run.status === 'in_progress') {
    return 'Currently processing'
  }
  if (run.status === 'completed') {
    return 'Locked after completion'
  }
  return null
}

function getRunDetailState(
  run: Pick<AnalysisRunDetail, 'status' | 'has_incomplete_results_warning'>,
): { title: string; description: string } | null {
  if (run.has_incomplete_results_warning) {
    return null
  }
  if (run.status === 'pending') {
    return {
      title: 'This run is queued',
      description:
        'The rerun request has been accepted and is waiting for the analysis workers to start processing.',
    }
  }
  if (run.status === 'in_progress') {
    return {
      title: 'This run is processing',
      description:
        'Batch work is still running for this analysis. Refresh the dialog after the queue finishes to review the final outcome.',
    }
  }
  if (run.status === 'completed') {
    return {
      title: 'This run is locked',
      description:
        'Completed runs stay view-only here. The absence of a rerun control is the safeguard for this status.',
    }
  }
  return null
}

function buildDynamicFilterOptions(values: string[]): StatusFilterOption<string>[] {
  return values.map((value) => ({ value, label: value }))
}

function DetailMetricCard({
  label,
  value,
  description,
}: {
  label: string
  value: string
  description?: string
}): JSX.Element {
  return (
    <article className="rounded-xl border border-border/70 bg-background px-4 py-3.5">
      <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground/90">
        {label}
      </p>
      <p className="mt-2 text-lg font-semibold text-foreground">{value}</p>
      {description ? <p className="mt-1 text-xs text-muted-foreground">{description}</p> : null}
    </article>
  )
}

export default function AnalysisRunManagementPage(): JSX.Element {
  const router = useRouter()
  const location = useRouterState({ select: (state) => state.location })
  const routeSearch = useMemo(
    () => (location.search as AnalysisRunRouteSearch | undefined) ?? {},
    [location.search],
  )
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null)
  const [searchInput, setSearchInput] = useState(routeSearch.analysisRunSearch ?? '')
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300)
  const page = parsePositiveInt(routeSearch.analysisRunPage) ?? 1
  const pageSize = parsePositiveInt(routeSearch.analysisRunPageSize) ?? DEFAULT_PAGE_SIZE
  const selectedSchoolYear = routeSearch.analysisRunSchoolYear ?? ALL_FILTER_VALUE
  const selectedSemester = routeSearch.analysisRunSemester ?? ALL_FILTER_VALUE
  const selectedAssessmentPeriod = routeSearch.analysisRunAssessmentPeriod ?? ALL_FILTER_VALUE
  const selectedStatus = routeSearch.analysisRunStatus ?? ALL_FILTER_VALUE

  const listQuery = useQuery(
    analysisRunListQueryOptions({
      page,
      pageSize,
      search: routeSearch.analysisRunSearch,
      schoolYearLabel: routeSearch.analysisRunSchoolYear,
      semester: routeSearch.analysisRunSemester,
      assessmentPeriod: routeSearch.analysisRunAssessmentPeriod,
      status: routeSearch.analysisRunStatus,
    }),
  )
  const detailQuery = useQuery({
    ...analysisRunDetailQueryOptions(selectedRunId ?? 0),
    enabled: selectedRunId != null,
  })
  const { rerunAnalysisRun, escalateAnalysisRunToFailed, isEscalating, isRerunning } =
    useAnalysisRunMutations()

  const schoolYearOptions = useMemo(
    () => buildDynamicFilterOptions(listQuery.data?.filters.school_year_labels ?? []),
    [listQuery.data?.filters.school_year_labels],
  )
  const semesterOptions = useMemo(
    () => buildDynamicFilterOptions(listQuery.data?.filters.semesters ?? []),
    [listQuery.data?.filters.semesters],
  )
  const pagination = useMemo(
    () =>
      buildPaginationState(
        page,
        pageSize,
        listQuery.data?.pagination.total_items ?? 0,
        listQuery.data?.pagination.total_pages ?? 0,
      ),
    [
      listQuery.data?.pagination.total_items,
      listQuery.data?.pagination.total_pages,
      page,
      pageSize,
    ],
  )

  const hasActiveFilters =
    Boolean(routeSearch.analysisRunSearch) ||
    Boolean(routeSearch.analysisRunSchoolYear) ||
    Boolean(routeSearch.analysisRunSemester) ||
    Boolean(routeSearch.analysisRunAssessmentPeriod) ||
    Boolean(routeSearch.analysisRunStatus) ||
    page !== 1 ||
    pageSize !== DEFAULT_PAGE_SIZE

  const updateRouteSearch = useCallback(
    (updates: Partial<AnalysisRunRouteSearch>, replace = true): void => {
      void router.navigate({
        to: location.pathname,
        replace,
        search: (prev) => {
          const next: Record<string, unknown> = {
            ...(prev as Record<string, unknown>),
            ...updates,
            view: 'analysis_runs',
          }
          for (const key of Object.keys(next)) {
            if (key === 'view' || key === 'notice') {
              continue
            }
            if (next[key] === undefined || next[key] === '') {
              delete next[key]
            }
          }
          return next
        },
      })
    },
    [location.pathname, router],
  )

  useEffect(() => {
    setSearchInput(routeSearch.analysisRunSearch ?? '')
  }, [routeSearch.analysisRunSearch])

  useEffect(() => {
    const canonicalSearch = routeSearch.analysisRunSearch ?? ''
    if (debouncedSearch !== searchInput.trim() || debouncedSearch === canonicalSearch) {
      return
    }
    updateRouteSearch(
      {
        analysisRunSearch: debouncedSearch || undefined,
        analysisRunPage: undefined,
      },
      true,
    )
  }, [debouncedSearch, routeSearch.analysisRunSearch, searchInput, updateRouteSearch])

  async function handleRerun(runId: number): Promise<void> {
    try {
      await rerunAnalysisRun(runId)
      toast.success('Analysis rerun queued.')
    } catch (error) {
      toast.error(resolveAnalysisErrorMessage(error, 'Unable to queue the analysis rerun.'))
    }
  }

  async function handleEscalate(runId: number): Promise<void> {
    try {
      await escalateAnalysisRunToFailed(runId)
      toast.success('Run escalated to failed.')
    } catch (error) {
      toast.error(resolveAnalysisErrorMessage(error, 'Unable to escalate the analysis run.'))
    }
  }

  function resetFilters(): void {
    setSearchInput('')
    updateRouteSearch(
      {
        analysisRunSearch: undefined,
        analysisRunSchoolYear: undefined,
        analysisRunSemester: undefined,
        analysisRunAssessmentPeriod: undefined,
        analysisRunStatus: undefined,
        analysisRunPage: undefined,
        analysisRunPageSize: undefined,
      },
      false,
    )
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Management"
        title="Analysis Runs"
        description="Review ended-period analysis runs, inspect failure or partial details, and trigger the allowed follow-up actions without leaving the admin workspace."
      />

      {!listQuery.isPending && !listQuery.isError ? (
        <FiltersToolbar
          search={
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search by evaluation period, academic year, semester, or assessment period"
                className="h-11 pl-9 pr-10"
                aria-label="Search analysis runs"
              />
              {searchInput ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 size-8 -translate-y-1/2"
                  aria-label="Clear analysis run search"
                  onClick={() => setSearchInput('')}
                >
                  <RotateCcw className="size-4" aria-hidden />
                </Button>
              ) : null}
            </div>
          }
          filters={
            <>
              <StatusFilterDropdown<string>
                value={selectedSchoolYear}
                options={schoolYearOptions}
                allValue={ALL_FILTER_VALUE}
                allOptionLabel="All academic years"
                triggerPlaceholder="Academic year"
                ariaLabel="Filter analysis runs by academic year"
                onValueChange={(value) =>
                  updateRouteSearch(
                    {
                      analysisRunSchoolYear: value === ALL_FILTER_VALUE ? undefined : value,
                      analysisRunPage: undefined,
                    },
                    false,
                  )
                }
              />
              <StatusFilterDropdown<string>
                value={selectedSemester}
                options={semesterOptions}
                allValue={ALL_FILTER_VALUE}
                allOptionLabel="All semesters"
                triggerPlaceholder="Semester"
                ariaLabel="Filter analysis runs by semester"
                onValueChange={(value) =>
                  updateRouteSearch(
                    {
                      analysisRunSemester: value === ALL_FILTER_VALUE ? undefined : value,
                      analysisRunPage: undefined,
                    },
                    false,
                  )
                }
              />
              <StatusFilterDropdown<string>
                value={selectedAssessmentPeriod}
                options={ASSESSMENT_PERIOD_OPTIONS}
                allValue={ALL_FILTER_VALUE}
                allOptionLabel="All assessment periods"
                triggerPlaceholder="Assessment period"
                ariaLabel="Filter analysis runs by assessment period"
                onValueChange={(value) =>
                  updateRouteSearch(
                    {
                      analysisRunAssessmentPeriod:
                        value === ALL_FILTER_VALUE
                          ? undefined
                          : (value as AnalysisRunAssessmentPeriod),
                      analysisRunPage: undefined,
                    },
                    false,
                  )
                }
              />
              <StatusFilterDropdown<string>
                value={selectedStatus}
                options={STATUS_OPTIONS}
                allValue={ALL_FILTER_VALUE}
                allOptionLabel="All statuses"
                triggerPlaceholder="Status"
                ariaLabel="Filter analysis runs by status"
                onValueChange={(value) =>
                  updateRouteSearch(
                    {
                      analysisRunStatus:
                        value === ALL_FILTER_VALUE ? undefined : (value as AnalysisRunStatus),
                      analysisRunPage: undefined,
                    },
                    false,
                  )
                }
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11"
                onClick={resetFilters}
                disabled={!hasActiveFilters}
                aria-label="Reset filters"
              >
                <RotateCcw className="size-4" aria-hidden />
              </Button>
            </>
          }
        />
      ) : null}

      {listQuery.isPending ? (
        <AnalysisLoadingState label="Loading the latest analysis runs for this university." />
      ) : null}

      {listQuery.isError ? (
        <AnalysisSurfaceState
          title="We couldn’t load analysis runs"
          description={resolveAnalysisErrorMessage(
            listQuery.error,
            'Try again after confirming the analysis pipeline flag and your admin session are active.',
          )}
          tone="error"
        />
      ) : null}

      {!listQuery.isPending && !listQuery.isError && listQuery.data?.data.length === 0 ? (
        <AnalysisSurfaceState
          title={hasActiveFilters ? 'No runs match these filters' : 'No analysis runs yet'}
          description={
            hasActiveFilters
              ? 'Try a broader search or clear one or more filters to see other analysis runs.'
              : 'Runs will appear here after an evaluation period ends and the analysis queue begins processing.'
          }
        />
      ) : null}

      {!listQuery.isPending && !listQuery.isError && (listQuery.data?.data.length ?? 0) > 0 ? (
        <section className="rounded-xl border border-border bg-card px-5 py-5 shadow-sm">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Evaluation period</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Triggered</TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listQuery.data?.data.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell className="align-top">
                      <div className="space-y-2">
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">{run.period_label}</p>
                          <p className="text-xs text-muted-foreground">
                            {run.school_year_label} · {run.semester} · {run.assessment_period}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            <span className="font-medium text-foreground">
                              {formatAnalysisCount(run.submission_count)}
                            </span>{' '}
                            evaluation submissions
                          </span>
                          <span>
                            <span className="font-medium text-foreground">
                              {formatAnalysisCount(run.qualitative_response_count)}
                            </span>{' '}
                            qualitative responses
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="align-top">
                      <div className="space-y-2">
                        <Badge
                          variant="outline"
                          className={cn(
                            'font-medium',
                            getAnalysisRunStatusToneClassName(run.status),
                          )}
                        >
                          {formatAnalysisRunStatus(run.status)}
                        </Badge>
                        {getRunStatusHelperText(run) ? (
                          <p className="text-xs text-muted-foreground">
                            {getRunStatusHelperText(run)}
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="align-top">
                      {formatAnalysisTimestamp(run.triggered_at)}
                    </TableCell>
                    <TableCell className="align-top">
                      {formatAnalysisTimestamp(run.completed_at)}
                    </TableCell>
                    <TableCell className="text-right align-top">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`View analysis run details for ${run.period_label}`}
                        onClick={() => setSelectedRunId(run.id)}
                      >
                        <Eye className="size-4" aria-hidden />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <TablePagination
            className="mt-4"
            pagination={pagination}
            onPageChange={(nextPage) =>
              updateRouteSearch(
                {
                  analysisRunPage: nextPage === 1 ? undefined : String(nextPage),
                },
                false,
              )
            }
            onPageSizeChange={(nextPageSize) =>
              updateRouteSearch(
                {
                  analysisRunPageSize:
                    nextPageSize === DEFAULT_PAGE_SIZE ? undefined : String(nextPageSize),
                  analysisRunPage: undefined,
                },
                false,
              )
            }
            disabled={listQuery.isFetching}
            isUpdating={listQuery.isFetching}
            updatingLabel="Refreshing runs"
          />
        </section>
      ) : null}

      <Dialog open={selectedRunId != null} onOpenChange={(open) => !open && setSelectedRunId(null)}>
        <DialogContent className="w-[min(72rem,calc(100%-1.5rem))] max-w-none overflow-hidden p-0">
          <div className="flex max-h-[min(88vh,52rem)] flex-col">
            <header className="border-b border-border/80 px-6 py-5">
              <DialogTitle className="text-left text-xl">Analysis run details</DialogTitle>
              <DialogDescription className="mt-2 text-left">
                Review run volume, batch-processing status, fallback usage, and the exact admin
                actions allowed by the current run state.
              </DialogDescription>
              {detailQuery.data ? (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Badge
                    variant="outline"
                    className={cn(
                      'font-medium',
                      getAnalysisRunStatusToneClassName(detailQuery.data.status),
                    )}
                  >
                    {formatAnalysisRunStatus(detailQuery.data.status)}
                  </Badge>
                  <p className="text-sm font-medium text-foreground">
                    {detailQuery.data.period_label}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {detailQuery.data.school_year_label} · {detailQuery.data.semester} ·{' '}
                    {detailQuery.data.assessment_period}
                  </p>
                </div>
              ) : null}
            </header>

            <div className="min-h-0 overflow-y-auto px-6 py-5">
              {detailQuery.isPending ? (
                <AnalysisLoadingState label="Loading the selected run details." />
              ) : null}

              {detailQuery.isError ? (
                <AnalysisSurfaceState
                  title="We couldn’t load this run"
                  description={resolveAnalysisErrorMessage(
                    detailQuery.error,
                    'Close the dialog and retry from the runs table.',
                  )}
                  tone="error"
                />
              ) : null}

              {detailQuery.data ? (
                <div className="space-y-5">
                  {detailQuery.data.has_incomplete_results_warning ? (
                    <AnalysisWarningState
                      title="This run has incomplete results"
                      description="The results tied to this run are marked as partial. Escalate the run to failed before requesting a fresh rerun."
                    />
                  ) : null}

                  {getRunDetailState(detailQuery.data) ? (
                    <AnalysisSurfaceState
                      title={getRunDetailState(detailQuery.data)?.title ?? ''}
                      description={getRunDetailState(detailQuery.data)?.description ?? ''}
                    />
                  ) : null}

                  <section className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
                    <article className="rounded-xl border border-border/70 bg-card px-5 py-4">
                      <h3 className="text-sm font-semibold text-foreground">
                        Run identity and timing
                      </h3>
                      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                        <div>
                          <dt className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground/90">
                            Triggered
                          </dt>
                          <dd className="mt-1 text-sm font-medium text-foreground">
                            {formatAnalysisTimestamp(detailQuery.data.triggered_at)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground/90">
                            Completed
                          </dt>
                          <dd className="mt-1 text-sm font-medium text-foreground">
                            {formatAnalysisTimestamp(detailQuery.data.completed_at)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground/90">
                            Form configuration
                          </dt>
                          <dd className="mt-1 text-sm font-medium capitalize text-foreground">
                            {detailQuery.data.form_config_type ?? 'Unavailable'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground/90">
                            No responses
                          </dt>
                          <dd className="mt-1 text-sm font-medium text-foreground">
                            {detailQuery.data.no_responses ? 'Yes' : 'No'}
                          </dd>
                        </div>
                      </dl>
                    </article>

                    <article className="rounded-xl border border-border/70 bg-card px-5 py-4">
                      <h3 className="text-sm font-semibold text-foreground">
                        Allowed admin actions
                      </h3>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Failed runs can be rerun. Partial runs must be escalated to failed before a
                        fresh rerun is permitted.
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Badge variant="outline" className="font-medium">
                          {detailQuery.data.can_rerun ? 'Rerun available' : 'Rerun unavailable'}
                        </Badge>
                        <Badge variant="outline" className="font-medium">
                          {detailQuery.data.requires_explicit_escalation
                            ? 'Escalation required'
                            : 'No escalation required'}
                        </Badge>
                      </div>
                    </article>
                  </section>

                  <section className="space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Run volume summary</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        These counts describe evaluation submissions and qualitative responses, not
                        batch-processing rows.
                      </p>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                      <DetailMetricCard
                        label="Evaluation submissions"
                        value={formatAnalysisCount(detailQuery.data.submission_count)}
                      />
                      <DetailMetricCard
                        label="Qualitative responses"
                        value={formatAnalysisCount(detailQuery.data.qualitative_response_count)}
                      />
                      <DetailMetricCard
                        label="Score composition"
                        value={formatAnalysisScoreComposition(detailQuery.data.score_composition)}
                      />
                      <DetailMetricCard
                        label="Fallback total"
                        value={formatAnalysisCount(
                          detailQuery.data.fallback_summary.total_fallback_count,
                        )}
                      />
                    </div>
                  </section>

                  <section className="space-y-3 rounded-xl border border-border/70 bg-card px-5 py-4">
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">
                        Batch processing summary
                      </h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        These metrics refer to processing batches, not individual responses.
                      </p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      <DetailMetricCard
                        label="Total batches"
                        value={formatAnalysisCount(detailQuery.data.batch_summary.total)}
                      />
                      <DetailMetricCard
                        label="Completed batches"
                        value={formatAnalysisCount(detailQuery.data.batch_summary.completed)}
                      />
                      <DetailMetricCard
                        label="In-progress batches"
                        value={formatAnalysisCount(detailQuery.data.batch_summary.in_progress)}
                      />
                      <DetailMetricCard
                        label="Pending batches"
                        value={formatAnalysisCount(detailQuery.data.batch_summary.pending)}
                      />
                      <DetailMetricCard
                        label="Skipped batches"
                        value={formatAnalysisCount(detailQuery.data.batch_summary.skipped)}
                      />
                      <DetailMetricCard
                        label="Failed batches"
                        value={formatAnalysisCount(detailQuery.data.batch_summary.failed)}
                      />
                    </div>
                  </section>

                  <section className="grid gap-5 lg:grid-cols-[0.95fr_1.05fr]">
                    <article className="rounded-xl border border-border/70 bg-card px-5 py-4">
                      <h3 className="text-sm font-semibold text-foreground">Fallback summary</h3>
                      <dl className="mt-4 space-y-3 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-muted-foreground">Response Gemini</dt>
                          <dd className="font-medium text-foreground">
                            {formatAnalysisCount(
                              detailQuery.data.fallback_summary.response_gemini_count,
                            )}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-muted-foreground">Response primary fallback</dt>
                          <dd className="font-medium text-foreground">
                            {formatAnalysisCount(
                              detailQuery.data.fallback_summary.response_primary_fallback_count,
                            )}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-muted-foreground">Keyphrase Gemini</dt>
                          <dd className="font-medium text-foreground">
                            {formatAnalysisCount(
                              detailQuery.data.fallback_summary.keyphrase_gemini_count,
                            )}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-muted-foreground">Keyphrase primary fallback</dt>
                          <dd className="font-medium text-foreground">
                            {formatAnalysisCount(
                              detailQuery.data.fallback_summary.keyphrase_primary_fallback_count,
                            )}
                          </dd>
                        </div>
                      </dl>
                    </article>

                    <article className="rounded-xl border border-border/70 bg-card px-5 py-4">
                      <h3 className="text-sm font-semibold text-foreground">Warnings and errors</h3>
                      {detailQuery.data.error_summary.length === 0 ? (
                        <p className="mt-4 text-sm text-muted-foreground">
                          No recorded batch errors for this run.
                        </p>
                      ) : (
                        <ul className="mt-4 space-y-3">
                          {detailQuery.data.error_summary.map((entry, index) => (
                            <li
                              key={`${detailQuery.data.id}-error-${index}`}
                              className="rounded-lg border border-border/70 bg-background px-3.5 py-3 text-sm text-muted-foreground"
                            >
                              <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5">
                                {JSON.stringify(entry, null, 2)}
                              </pre>
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                  </section>
                </div>
              ) : null}
            </div>

            <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border/80 px-6 py-4">
              {detailQuery.data?.requires_explicit_escalation ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleEscalate(detailQuery.data.id)}
                  disabled={isEscalating || isRerunning}
                >
                  <AlertTriangle className="mr-2 size-4" aria-hidden />
                  Escalate To Failed
                </Button>
              ) : null}
              {detailQuery.data?.can_rerun ? (
                <Button
                  type="button"
                  onClick={() => void handleRerun(detailQuery.data.id)}
                  disabled={isRerunning || isEscalating}
                >
                  <RefreshCcw className="mr-2 size-4" aria-hidden />
                  Rerun Analysis
                </Button>
              ) : null}
              <Button type="button" variant="ghost" onClick={() => setSelectedRunId(null)}>
                Close
              </Button>
            </footer>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
