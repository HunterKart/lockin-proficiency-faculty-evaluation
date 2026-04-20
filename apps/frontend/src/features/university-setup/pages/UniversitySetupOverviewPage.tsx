import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Eye,
  FileSpreadsheet,
  ListChecks,
  Loader2,
  Search,
} from 'lucide-react'

import {
  getUniversitySetupReadiness,
  listUniversitySetupImportSessions,
  type UniversitySetupImportOverviewFilterStatus,
  type UniversitySetupImportOverviewItem,
  type UniversitySetupImportType,
} from '@/api/university-admin/university-setup-imports'
import { listHistoricalEvaluationsImportRows } from '@/api/university-admin/historical-evaluations'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import MetricCard from '@/components/common/MetricCard'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { UNIVERSITY_SETUP_READINESS_QUERY_KEY } from '@/features/university-setup/query-defaults'
import { useDebouncedValue } from '@/hooks/use-debounce'

const QUERY_KEY = ['university-setup', 'imports', 'overview'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]

type TypeFilter = 'all' | UniversitySetupImportType

function formatReadinessStatus(status: 'ready' | 'recommended' | 'blocked'): string {
  if (status === 'ready') return 'Ready'
  if (status === 'recommended') return 'Recommended'
  return 'Not ready yet'
}

function readinessTone(status: 'ready' | 'recommended' | 'blocked'): string {
  if (status === 'ready') {
    return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
  }
  if (status === 'recommended') {
    return 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
  }
  return 'bg-muted text-muted-foreground'
}

function searchToObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  return search as Record<string, unknown>
}

function parseSearchSessionId(search: unknown): number | null {
  const raw = searchToObject(search).importSessionId
  const parsed = typeof raw === 'string' ? Number(raw) : Number.NaN
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

function formatImportType(importType: UniversitySetupImportType): string {
  if (importType === 'departments_programs') return 'Departments & Programs'
  if (importType === 'subjects') return 'Subjects'
  if (importType === 'subject_offerings') return 'Subject Offerings'
  if (importType === 'enrollments') return 'Enrollments'
  if (importType === 'users') return 'Users'
  return 'Historical Evaluations'
}

function formatStatus(status: UniversitySetupImportOverviewItem['status']): string {
  if (status === 'analysis_queued') return 'Queued for analysis'
  if (status === 'analyzing') return 'Analyzing'
  if (status === 'ready_for_apply') return 'Ready for review'
  if (status === 'analysis_failed') return 'Analysis failed'
  if (status === 'apply_queued') return 'Queued for import'
  if (status === 'applying') return 'Importing'
  if (status === 'apply_failed') return 'Import failed'
  if (status === 'completed') return 'Completed'
  return 'Expired'
}

function statusTone(status: UniversitySetupImportOverviewItem['status']): string {
  if (status === 'completed') return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
  if (status === 'ready_for_apply') return 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
  if (status === 'analysis_failed' || status === 'apply_failed')
    return 'bg-destructive/10 text-destructive'
  if (
    status === 'analysis_queued' ||
    status === 'analyzing' ||
    status === 'apply_queued' ||
    status === 'applying'
  ) {
    return 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
  }
  return 'bg-muted text-muted-foreground'
}

function formatTimestamp(value: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function sourceViewForImport(importType: UniversitySetupImportType): string {
  if (importType === 'departments_programs') return 'university_setup_departments_programs'
  if (importType === 'subjects') return 'university_setup_subjects'
  if (importType === 'subject_offerings') return 'university_setup_subject_offerings'
  if (importType === 'enrollments') return 'university_setup_enrollments'
  if (importType === 'users') return 'university_setup_users'
  return 'university_setup_historical_data'
}

function isInProgress(status: UniversitySetupImportOverviewItem['status']): boolean {
  return (
    status === 'analysis_queued' ||
    status === 'analyzing' ||
    status === 'apply_queued' ||
    status === 'applying'
  )
}

function canResumeReview(item: UniversitySetupImportOverviewItem): boolean {
  return item.hasStagedRows && item.status === 'ready_for_apply'
}

export default function UniversitySetupOverviewPage(): JSX.Element {
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const searchSessionId = parseSearchSessionId(location.search)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [statusFilter, setStatusFilter] = useState<UniversitySetupImportOverviewFilterStatus>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [selectedItem, setSelectedItem] = useState<UniversitySetupImportOverviewItem | null>(null)
  const [readinessOpen, setReadinessOpen] = useState(false)

  const overviewQuery = useQuery({
    queryKey: [...QUERY_KEY, debouncedSearch, typeFilter, statusFilter, page, pageSize],
    queryFn: () =>
      listUniversitySetupImportSessions({
        q: debouncedSearch,
        type: typeFilter,
        status: statusFilter,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data) return false
      return data.summary.inProgressCount > 0 ? 5000 : false
    },
    refetchOnWindowFocus: true,
  })
  const readinessQuery = useQuery({
    queryKey: UNIVERSITY_SETUP_READINESS_QUERY_KEY,
    queryFn: getUniversitySetupReadiness,
    refetchOnWindowFocus: true,
  })

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, typeFilter, statusFilter])

  useEffect(() => {
    if (!searchSessionId || !overviewQuery.data) return
    const matchedItem =
      overviewQuery.data.items.find((item) => item.sessionId === searchSessionId) ?? null
    if (matchedItem) {
      setSelectedItem(matchedItem)
    }
  }, [overviewQuery.data, searchSessionId])

  const statusOptions = useMemo(
    () => [
      { value: 'all', label: 'All statuses' },
      { value: 'in_progress', label: 'In progress' },
      { value: 'ready_for_review', label: 'Ready for review' },
      { value: 'failed', label: 'Failed' },
      { value: 'completed', label: 'Completed' },
    ],
    [],
  )
  const typeOptions = useMemo(
    () => [
      { value: 'all', label: 'All imports' },
      { value: 'departments_programs', label: 'Departments & Programs' },
      { value: 'subjects', label: 'Subjects' },
      { value: 'subject_offerings', label: 'Subject Offerings' },
      { value: 'enrollments', label: 'Enrollments' },
      { value: 'users', label: 'Users' },
      { value: 'historical_evaluations', label: 'Historical Evaluations' },
    ],
    [],
  )
  const summary = overviewQuery.data?.summary
  const failedHistoricalRowsQuery = useQuery({
    queryKey: [...QUERY_KEY, 'failed-rows', selectedItem?.sessionId],
    queryFn: () =>
      listHistoricalEvaluationsImportRows({
        sessionId: selectedItem?.sessionId as number,
        page: 1,
        pageSize: 10,
        status: 'issue',
      }),
    enabled:
      selectedItem?.importType === 'historical_evaluations' &&
      selectedItem.hasStagedRows &&
      (selectedItem.status === 'analysis_failed' || selectedItem.status === 'apply_failed'),
  })

  async function clearSummarySearchParam(): Promise<void> {
    const searchObject = searchToObject(location.search)
    if (!('importSessionId' in searchObject)) return
    delete searchObject.importSessionId
    await navigate({ to: location.pathname, search: searchObject, replace: true })
  }

  async function navigateToImport(item: UniversitySetupImportOverviewItem, includeSession = false) {
    await navigate({
      to: location.pathname,
      search: {
        ...searchToObject(location.search),
        view: sourceViewForImport(item.importType),
        ...(includeSession ? { importSessionId: String(item.sessionId) } : {}),
      },
    })
  }

  return (
    <section aria-label="University setup import overview" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Overview"
        description="Monitor active and recent import activity across the full onboarding sequence."
        actions={
          <Button variant="outline" onClick={() => setReadinessOpen(true)}>
            <ListChecks className="mr-2 size-4" />
            Setup checklist
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="In Progress"
          value={summary?.inProgressCount ?? 0}
          icon={<Clock3 className="size-5" />}
          accentClassName="bg-amber-500/80"
          iconContainerClassName="bg-amber-500/10 text-amber-700 dark:text-amber-300"
        />
        <MetricCard
          title="Ready for Review"
          value={summary?.readyForReviewCount ?? 0}
          icon={<FileSpreadsheet className="size-5" />}
          accentClassName="bg-sky-500/80"
          iconContainerClassName="bg-sky-500/10 text-sky-700 dark:text-sky-300"
        />
        <MetricCard
          title="Failed"
          value={summary?.failedCount ?? 0}
          icon={<AlertTriangle className="size-5" />}
          accentClassName="bg-destructive/80"
          iconContainerClassName="bg-destructive/10 text-destructive"
        />
        <MetricCard
          title="Completed"
          value={summary?.completedCount ?? 0}
          icon={<CheckCircle2 className="size-5" />}
          accentClassName="bg-emerald-500/80"
          iconContainerClassName="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
        />
      </div>

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by filename, import type, session id, or admin"
              aria-label="Search import overview"
              className="pl-9"
            />
          </div>
        }
        filters={
          <>
            <StatusFilterDropdown
              value={typeFilter}
              options={typeOptions}
              allValue="all"
              onValueChange={(value) => setTypeFilter(value as TypeFilter)}
              triggerPlaceholder="Import type"
              allOptionLabel="All imports"
              ariaLabel="Filter import overview by import type"
            />
            <StatusFilterDropdown
              value={statusFilter}
              options={statusOptions}
              allValue="all"
              onValueChange={(value) =>
                setStatusFilter(value as UniversitySetupImportOverviewFilterStatus)
              }
              triggerPlaceholder="Status"
              allOptionLabel="All statuses"
              ariaLabel="Filter import overview by status"
            />
          </>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table aria-label="University setup import sessions">
          <TableHeader>
            <TableRow>
              <TableHead>Import</TableHead>
              <TableHead>Filename</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Rows</TableHead>
              <TableHead>Issues</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead>Started By</TableHead>
              <TableHead className="text-center">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {overviewQuery.isLoading ? (
              <PageTableMessageRow
                colSpan={8}
                pageSize={pageSize}
                className="text-center text-sm text-muted-foreground"
              >
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" />
                  Loading imports...
                </span>
              </PageTableMessageRow>
            ) : overviewQuery.isError ? (
              <PageTableMessageRow
                colSpan={8}
                pageSize={pageSize}
                className="text-center text-sm text-destructive"
              >
                Unable to load import activity right now.
              </PageTableMessageRow>
            ) : (overviewQuery.data?.items.length ?? 0) === 0 ? (
              <PageTableMessageRow
                colSpan={8}
                pageSize={pageSize}
                className="text-center text-sm text-muted-foreground"
              >
                No import activity matches the current search or filters.
              </PageTableMessageRow>
            ) : (
              overviewQuery.data?.items.map((item) => (
                <TableRow key={item.sessionId}>
                  <TableCell className="font-medium text-foreground">
                    {formatImportType(item.importType)}
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      <p className="text-foreground">{item.sourceFilename}</p>
                      <p className="text-xs text-muted-foreground">Session #{item.sessionId}</p>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={statusTone(item.status)}>
                      {formatStatus(item.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {item.validRows}/{item.rowsDetected}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {item.errorCount} error(s) · {item.warningCount} warning(s)
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatTimestamp(item.completedAt ?? item.updatedAt)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {item.createdByDisplayName ?? '-'}
                  </TableCell>
                  <TableCell className="text-center">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground hover:text-primary"
                          aria-label={`View details for ${item.sourceFilename}`}
                          onClick={() => setSelectedItem(item)}
                        >
                          <Eye className="size-4" aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top" sideOffset={6}>
                        View details
                      </TooltipContent>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))
            )}
            {!overviewQuery.isLoading &&
            !overviewQuery.isError &&
            (overviewQuery.data?.items.length ?? 0) > 0
              ? PageTableFillerRows({
                  colSpan: 8,
                  rowCount: overviewQuery.data?.items.length ?? 0,
                  pageSize,
                })
              : null}
          </TableBody>
        </Table>

        {shouldRenderTablePagination(
          overviewQuery.data?.pagination ?? {
            page,
            pageSize,
            totalItems: 0,
            totalPages: 1,
          },
        ) ? (
          <div className="border-t border-border px-4 py-3">
            <TablePagination
              pagination={
                overviewQuery.data?.pagination ?? {
                  page,
                  pageSize,
                  totalItems: 0,
                  totalPages: 1,
                }
              }
              onPageChange={setPage}
              onPageSizeChange={(nextPageSize) => {
                setPageSize(nextPageSize)
                setPage(1)
              }}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              showFirstLastButtons={false}
            />
          </div>
        ) : null}
      </div>

      <Dialog open={readinessOpen} onOpenChange={setReadinessOpen}>
        <DialogContent className="grid max-h-[calc(100vh-6rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="border-b px-6 py-5 text-left">
            <DialogTitle>Setup Checklist</DialogTitle>
            <DialogDescription>
              Follow setup order before running later imports. Items only show navigation when they
              are ready.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto px-6 py-4">
            <div className="space-y-3">
              {readinessQuery.isLoading ? (
                <div className="flex min-h-40 items-center justify-center rounded-xl border border-border bg-background">
                  <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    Loading setup checklist...
                  </span>
                </div>
              ) : readinessQuery.isError ? (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                  Unable to load setup checklist right now.
                </div>
              ) : (
                (readinessQuery.data?.items ?? []).map((item, index) => (
                  <div
                    key={item.view}
                    className="flex items-start gap-3 rounded-xl border border-border bg-background px-4 py-4"
                  >
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/30 text-sm font-semibold text-foreground">
                      {index + 1}
                    </div>
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">{item.title}</p>
                          <p className="text-sm text-muted-foreground">{item.message}</p>
                        </div>
                        <Badge variant="outline" className={readinessTone(item.status)}>
                          {formatReadinessStatus(item.status)}
                        </Badge>
                      </div>
                      <div className="flex flex-col gap-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                        <span>Current count: {item.count}</span>
                        {item.actionView && item.actionLabel ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setReadinessOpen(false)
                              void navigate({
                                to: location.pathname,
                                search: {
                                  ...searchToObject(location.search),
                                  view: item.actionView,
                                },
                              })
                            }}
                          >
                            {item.actionLabel}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
          <DialogFooter className="border-t px-6 py-4">
            <Button variant="outline" onClick={() => setReadinessOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={selectedItem != null}
        onOpenChange={(open) => {
          if (open) return
          setSelectedItem(null)
          void clearSummarySearchParam()
        }}
      >
        <DialogContent className="grid max-h-[calc(100vh-6rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="border-b px-6 py-5 text-left">
            <DialogTitle>Import Summary</DialogTitle>
            <DialogDescription>
              Review the latest known state for this University Setup import session.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto px-6 py-5">
            {selectedItem ? (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-xl border border-border bg-muted/10 px-4 py-4">
                    <p className="text-xs font-semibold text-muted-foreground">IMPORT</p>
                    <p className="mt-1 font-medium text-foreground">
                      {formatImportType(selectedItem.importType)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-muted/10 px-4 py-4">
                    <p className="text-xs font-semibold text-muted-foreground">STATUS</p>
                    <p className="mt-1 font-medium text-foreground">
                      {formatStatus(selectedItem.status)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-muted/10 px-4 py-4 xl:col-span-2">
                    <p className="text-xs font-semibold text-muted-foreground">FILENAME</p>
                    <p className="mt-1 font-medium text-foreground">
                      {selectedItem.sourceFilename}
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-border bg-background px-4 py-4">
                    <p className="text-xs font-semibold text-muted-foreground">ROWS DETECTED</p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {selectedItem.rowsDetected}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background px-4 py-4">
                    <p className="text-xs font-semibold text-muted-foreground">VALID ROWS</p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {selectedItem.validRows}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background px-4 py-4">
                    <p className="text-xs font-semibold text-muted-foreground">WARNINGS</p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {selectedItem.warningCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background px-4 py-4">
                    <p className="text-xs font-semibold text-muted-foreground">ERRORS</p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {selectedItem.errorCount}
                    </p>
                  </div>
                </div>

                {selectedItem.globalErrors.length > 0 ? (
                  <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-4 text-sm text-destructive">
                    {selectedItem.globalErrors.map((message) => (
                      <p key={message}>{message}</p>
                    ))}
                  </div>
                ) : null}

                {selectedItem.importType === 'historical_evaluations' &&
                selectedItem.hasStagedRows &&
                (selectedItem.status === 'analysis_failed' ||
                  selectedItem.status === 'apply_failed') ? (
                  <div className="rounded-xl border border-border bg-background px-4 py-4">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">Failed row preview</p>
                      <p className="text-sm text-muted-foreground">
                        Review retained failed rows here. This stays inside Overview and does not
                        reopen the source page as a live review draft.
                      </p>
                    </div>
                    {failedHistoricalRowsQuery.isLoading ? (
                      <div className="mt-4 rounded-lg border border-border bg-muted/10 px-4 py-6 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="size-4 animate-spin" />
                          Loading failed rows...
                        </span>
                      </div>
                    ) : failedHistoricalRowsQuery.isError ? (
                      <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                        Unable to load retained failed rows right now.
                      </div>
                    ) : (failedHistoricalRowsQuery.data?.rows.length ?? 0) === 0 ? (
                      <div className="mt-4 rounded-lg border border-border bg-muted/10 px-4 py-3 text-sm text-muted-foreground">
                        No retained failed rows are available for this session.
                      </div>
                    ) : (
                      <div className="mt-4 space-y-3">
                        {failedHistoricalRowsQuery.data?.rows.map((row) => (
                          <div
                            key={row.rowNumber}
                            className="rounded-lg border border-border bg-muted/10 px-4 py-3"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-medium text-foreground">Row {row.rowNumber}</p>
                              <Badge
                                variant="outline"
                                className={statusTone(
                                  row.status === 'error' ? 'apply_failed' : 'ready_for_apply',
                                )}
                              >
                                {row.status === 'error' ? 'Error' : 'Warning'}
                              </Badge>
                            </div>
                            <p className="mt-2 text-sm font-medium text-foreground">
                              {row.studentLastName}, {row.studentFirstName}
                              {' · '}
                              {row.subjectOfferingEdpCode ?? 'No offering code'}
                            </p>
                            <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                              {row.messages.map((message) => (
                                <p key={`${row.rowNumber}-${message}`}>{message}</p>
                              ))}
                            </div>
                          </div>
                        ))}
                        {(failedHistoricalRowsQuery.data?.pagination.totalItems ?? 0) >
                        (failedHistoricalRowsQuery.data?.rows.length ?? 0) ? (
                          <p className="text-xs text-muted-foreground">
                            Showing first {failedHistoricalRowsQuery.data?.rows.length ?? 0} failed
                            row previews from this session.
                          </p>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : null}

                {selectedItem.resultSummary ? (
                  <div className="rounded-xl border border-border bg-background px-4 py-4">
                    <p className="text-sm font-semibold text-foreground">Result details</p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {Object.entries(selectedItem.resultSummary).map(([key, value]) => (
                        <div key={key}>
                          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            {key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}
                          </p>
                          <p className="mt-1 text-sm font-medium text-foreground">
                            {String(value)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
          <DialogFooter className="border-t px-6 py-4 sm:justify-between">
            <Button
              variant="outline"
              onClick={() => {
                setSelectedItem(null)
                void clearSummarySearchParam()
              }}
            >
              Close
            </Button>
            {selectedItem ? (
              <div className="flex items-center gap-2">
                {canResumeReview(selectedItem) ? (
                  <Button onClick={() => void navigateToImport(selectedItem, true)}>
                    Resume review
                  </Button>
                ) : null}
                {isInProgress(selectedItem.status) ? (
                  <Button variant="outline" onClick={() => void navigateToImport(selectedItem)}>
                    Open source page
                  </Button>
                ) : null}
              </div>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
