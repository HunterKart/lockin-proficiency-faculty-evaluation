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
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import MetricCard from '@/components/common/MetricCard'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination } from '@/components/common/TablePagination'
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
import { useDebouncedValue } from '@/hooks/use-debounce'

const QUERY_KEY = ['university-setup', 'imports', 'overview'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]

type TypeFilter = 'all' | UniversitySetupImportType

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
  return (
    item.hasStagedRows &&
    (item.status === 'ready_for_apply' ||
      item.status === 'analysis_failed' ||
      item.status === 'apply_failed')
  )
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
  const [pageSize, setPageSize] = useState(10)
  const [selectedItem, setSelectedItem] = useState<UniversitySetupImportOverviewItem | null>(null)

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
    queryKey: [...QUERY_KEY, 'readiness'],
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

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">Readiness</h2>
            <p className="text-sm text-muted-foreground">
              Follow the setup dependencies that can block later imports.
            </p>
          </div>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {(readinessQuery.data?.items ?? []).map((item) => (
            <div
              key={item.view}
              className="rounded-xl border border-border/80 bg-background px-4 py-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-foreground">{item.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{item.message}</p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    item.status === 'blocked'
                      ? 'bg-destructive/10 text-destructive'
                      : item.status === 'recommended'
                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  }
                >
                  {item.status}
                </Badge>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">Current count: {item.count}</p>
                {item.actionView && item.actionLabel ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void navigate({
                        to: location.pathname,
                        search: { ...searchToObject(location.search), view: item.actionView },
                      })
                    }
                  >
                    {item.actionLabel}
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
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
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="px-6 py-16 text-center text-sm text-muted-foreground"
                >
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" />
                    Loading imports...
                  </span>
                </TableCell>
              </TableRow>
            ) : overviewQuery.isError ? (
              <TableRow>
                <TableCell colSpan={8} className="px-6 py-16 text-center text-sm text-destructive">
                  Unable to load import activity right now.
                </TableCell>
              </TableRow>
            ) : (overviewQuery.data?.items.length ?? 0) === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="px-6 py-16 text-center text-sm text-muted-foreground"
                >
                  No import activity matches the current search or filters.
                </TableCell>
              </TableRow>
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
          </TableBody>
        </Table>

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
      </div>

      <Dialog
        open={selectedItem != null}
        onOpenChange={(open) => {
          if (open) return
          setSelectedItem(null)
          void clearSummarySearchParam()
        }}
      >
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Import Summary</DialogTitle>
            <DialogDescription>
              Review the latest known state for this University Setup import session.
            </DialogDescription>
          </DialogHeader>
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
                  <p className="mt-1 font-medium text-foreground">{selectedItem.sourceFilename}</p>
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

              {selectedItem.resultSummary ? (
                <div className="rounded-xl border border-border bg-background px-4 py-4">
                  <p className="text-sm font-semibold text-foreground">Result details</p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {Object.entries(selectedItem.resultSummary).map(([key, value]) => (
                      <div key={key}>
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          {key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}
                        </p>
                        <p className="mt-1 text-sm font-medium text-foreground">{String(value)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter className="sm:justify-between">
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
