import { useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { AlertTriangle, Eye, RefreshCcw, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'

import type {
  AnalysisRunDetail,
  AnalysisRunIssue,
  AnalysisRunListItem,
  AnalysisRunStatus,
} from '@/api/evaluations/analysis'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import { PageTableFillerRows, PageTableStateCard } from '@/components/common/page-table'
import {
  StatusFilterDropdown,
  type StatusFilterOption,
} from '@/components/common/StatusFilterDropdown'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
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
  formatAnalysisAssessmentPeriodLabel,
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
const ANALYSIS_RUN_TABLE_ROW_SKELETON_COUNT = 5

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

function getIssueToneClassName(severity: AnalysisRunIssue['severity']): string {
  if (severity === 'high') {
    return 'border-destructive/30 bg-destructive/5'
  }
  if (severity === 'medium') {
    return 'border-amber-300/60 bg-amber-50/80'
  }
  return 'border-border/70 bg-background'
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

function AnalysisRunsTable({
  runs,
  isLoading,
  isError,
  pageSize,
  hasActiveFilters,
  onRetry,
  onClearFilters,
  onOpenDetail,
}: {
  runs: AnalysisRunListItem[]
  isLoading: boolean
  isError: boolean
  pageSize: number
  hasActiveFilters: boolean
  onRetry: () => void
  onClearFilters: () => void
  onOpenDetail: (runId: number) => void
}): JSX.Element {
  if (isLoading) {
    return (
      <Table className="table-fixed min-w-[1060px]" aria-hidden="true">
        <TableHeader className="bg-muted/40">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[39%] px-4 py-3">Evaluation Period</TableHead>
            <TableHead className="w-[19%] px-4 py-3 text-center">Status</TableHead>
            <TableHead className="w-[16%] px-4 py-3">Triggered</TableHead>
            <TableHead className="w-[16%] px-4 py-3">Completed</TableHead>
            <TableHead className="w-[10%] px-4 py-3 text-center">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: ANALYSIS_RUN_TABLE_ROW_SKELETON_COUNT }).map((_, index) => (
            <TableRow key={`analysis-run-row-skeleton-${index}`} className="hover:bg-transparent">
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="mt-2 h-3 w-3/5" />
                <Skeleton className="mt-3 h-3 w-full" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="mx-auto h-6 w-24 rounded-full" />
                <Skeleton className="mx-auto mt-2 h-3 w-24" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-5/6" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-5/6" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="mx-auto h-9 w-9 rounded-md" />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  if (isError) {
    return (
      <PageTableStateCard pageSize={pageSize} className="text-center">
        <div className="flex flex-col items-center justify-center gap-3">
          <p className="text-base font-semibold text-foreground">Unable to load analysis runs</p>
          <p className="max-w-md text-sm text-muted-foreground">Please refresh or try again.</p>
          <Button variant="outline" onClick={onRetry}>
            Retry
          </Button>
        </div>
      </PageTableStateCard>
    )
  }

  if (runs.length === 0) {
    return (
      <PageTableStateCard pageSize={pageSize}>
        <OperationalDataEmptyState
          title={
            hasActiveFilters ? 'No analysis runs match current filters' : 'No analysis runs yet'
          }
          description={
            hasActiveFilters
              ? 'Clear search or filters to review more analysis runs.'
              : 'Runs will appear here after an evaluation period ends and the analysis queue begins processing.'
          }
          actionLabel={hasActiveFilters ? 'Clear filters' : undefined}
          actionVariant="outline"
          onAction={hasActiveFilters ? onClearFilters : undefined}
        />
      </PageTableStateCard>
    )
  }

  return (
    <Table className="table-fixed min-w-[1060px]" aria-label="Analysis runs">
      <TableHeader className="bg-muted/40">
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-[39%] px-4 py-3">Evaluation Period</TableHead>
          <TableHead className="w-[19%] px-4 py-3 text-center">Status</TableHead>
          <TableHead className="w-[16%] px-4 py-3">Triggered</TableHead>
          <TableHead className="w-[16%] px-4 py-3">Completed</TableHead>
          <TableHead className="w-[10%] px-4 py-3 text-center">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {runs.map((run) => (
          <TableRow key={run.id}>
            <TableCell className="px-4 py-3 align-middle">
              <div className="space-y-2">
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold text-foreground">{run.period_label}</p>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {run.school_year_label} · {run.semester} ·{' '}
                    {formatAnalysisAssessmentPeriodLabel(run.assessment_period)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-muted-foreground">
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
            <TableCell className="px-4 py-3 align-middle">
              <div className="flex flex-col items-center gap-2 text-center">
                <Badge
                  variant="outline"
                  className={cn('font-medium', getAnalysisRunStatusToneClassName(run.status))}
                >
                  {formatAnalysisRunStatus(run.status)}
                </Badge>
                {getRunStatusHelperText(run) ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {getRunStatusHelperText(run)}
                  </p>
                ) : null}
              </div>
            </TableCell>
            <TableCell className="px-4 py-3 align-middle text-sm text-foreground">
              {formatAnalysisTimestamp(run.triggered_at)}
            </TableCell>
            <TableCell className="px-4 py-3 align-middle text-sm text-foreground">
              {formatAnalysisTimestamp(run.completed_at)}
            </TableCell>
            <TableCell className="px-4 py-3 align-middle">
              <div className="flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`View analysis run details for ${run.period_label}`}
                  onClick={() => onOpenDetail(run.id)}
                >
                  <Eye className="size-4" aria-hidden />
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
        {PageTableFillerRows({
          colSpan: 5,
          rowCount: runs.length,
          pageSize,
        })}
      </TableBody>
    </Table>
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

      <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
        <div className="overflow-x-auto">
          <AnalysisRunsTable
            runs={listQuery.data?.data ?? []}
            isLoading={listQuery.isPending && !listQuery.data}
            isError={listQuery.isError && !listQuery.data}
            pageSize={pagination.pageSize}
            hasActiveFilters={hasActiveFilters}
            onRetry={() => {
              void listQuery.refetch()
            }}
            onClearFilters={resetFilters}
            onOpenDetail={setSelectedRunId}
          />
        </div>

        {!listQuery.isPending && !listQuery.isError && (listQuery.data?.data.length ?? 0) > 0 ? (
          <div className="border-t border-border px-4 py-3">
            <TablePagination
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
          </div>
        ) : null}
      </div>

      <Dialog open={selectedRunId != null} onOpenChange={(open) => !open && setSelectedRunId(null)}>
        <DialogContent className="w-[calc(100%-1.5rem)] max-w-[calc(100%-1.5rem)] overflow-hidden p-0 sm:w-[min(82rem,calc(100vw-3rem))] sm:max-w-[min(82rem,calc(100vw-3rem))]">
          <div className="flex max-h-[min(88vh,52rem)] flex-col">
            <header className="border-b border-border/80 px-6 py-5">
              <DialogTitle className="text-left text-xl">Analysis Run Details</DialogTitle>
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
                    {formatAnalysisAssessmentPeriodLabel(detailQuery.data.assessment_period)}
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
                        Run Identity and Timing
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
                        Allowed Admin Actions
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
                      <h3 className="text-sm font-semibold text-foreground">Run Volume Summary</h3>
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
                        Batch Processing Summary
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
                      <h3 className="text-sm font-semibold text-foreground">Fallback Summary</h3>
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
                      <h3 className="text-sm font-semibold text-foreground">Warnings and Errors</h3>
                      {detailQuery.data.issues.length === 0 ? (
                        <p className="mt-4 text-sm text-muted-foreground">
                          No recorded warnings or errors for this run.
                        </p>
                      ) : (
                        <ul className="mt-4 space-y-3">
                          {detailQuery.data.issues.map((issue, index) => (
                            <li
                              key={`${detailQuery.data.id}-error-${index}`}
                              className={cn(
                                'rounded-lg border px-3.5 py-3 text-sm text-muted-foreground',
                                getIssueToneClassName(issue.severity),
                              )}
                            >
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="font-semibold text-foreground">{issue.title}</p>
                                  <Badge variant="outline" className="font-medium capitalize">
                                    {issue.severity}
                                  </Badge>
                                  {issue.affected_batch != null ? (
                                    <Badge variant="outline" className="font-medium">
                                      Batch {issue.affected_batch + 1}
                                    </Badge>
                                  ) : null}
                                </div>
                                <p className="text-sm text-foreground">{issue.summary}</p>
                                <p className="text-sm text-muted-foreground">
                                  Recommended action: {issue.recommended_action}
                                </p>
                                {issue.technical_details ? (
                                  <details className="rounded-md border border-border/60 bg-background px-3 py-2">
                                    <summary className="cursor-pointer text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
                                      Technical details
                                    </summary>
                                    <div className="mt-2 space-y-2">
                                      {issue.technical_code ? (
                                        <p className="text-xs font-medium text-foreground">
                                          Code: {issue.technical_code}
                                        </p>
                                      ) : null}
                                      <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-muted-foreground">
                                        {JSON.stringify(issue.technical_details, null, 2)}
                                      </pre>
                                    </div>
                                  </details>
                                ) : null}
                              </div>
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
