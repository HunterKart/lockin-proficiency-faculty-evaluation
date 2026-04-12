import type { JSX } from 'react'
import { useEffect, useState } from 'react'

import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  Archive,
  BadgeCheck,
  CheckCircle2,
  CircleX,
  ClipboardCheck,
  Clock3,
  Download,
  Eye,
  FileClock,
  Search,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  bulkArchiveRegistrationRequests,
  listRegistrationRequests,
  type ListRegistrationRequestsParams,
  type RegistrationListItem,
  type RegistrationListResponse,
  type RegistrationQueryStatus,
  type RegistrationStatus,
} from '@/api/admin/registration'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import { TablePagination } from '@/components/common/TablePagination'
import { PageTableFillerRows, PageTableStateCard } from '@/components/common/page-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import RequestDetailModal from '@/features/super-admin/registration/request-detail-modal'
import SuperAdminMetricCard, {
  type SuperAdminMetricCardDefinition,
} from '@/features/super-admin/SuperAdminMetricCard'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useIsMobile } from '@/hooks/use-mobile'
import { parseApiError } from '@/lib/api-error'

type RegistrationQueueFilter = RegistrationQueryStatus | 'in_review'

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100]
const STATUS_FILTER_OPTIONS: Array<{ value: RegistrationQueueFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'pending_review', label: 'Pending Review' },
  { value: 'pending_contract', label: 'Pending Contract' },
  { value: 'in_review', label: 'In Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'archived', label: 'Archived' },
]
const IN_REVIEW_SOURCE_STATUSES: RegistrationStatus[] = ['pending_review', 'pending_contract']
const EMPTY_REQUEST_ROWS: RegistrationListItem[] = []

function buildListParams(
  filter: RegistrationQueryStatus,
  search: string,
  page: number,
  pageSize: number,
): ListRegistrationRequestsParams {
  const params: ListRegistrationRequestsParams = { page, pageSize }
  if (filter !== 'all') {
    params.status = filter
  }
  if (search.length > 0) {
    params.search = search
  }
  return params
}

function sortBySubmittedAtDesc(items: RegistrationListItem[]): RegistrationListItem[] {
  return [...items].sort((left, right) => {
    const leftTime = left.submittedAt ? Date.parse(left.submittedAt) : 0
    const rightTime = right.submittedAt ? Date.parse(right.submittedAt) : 0
    if (leftTime === rightTime) return right.id - left.id
    return rightTime - leftTime
  })
}

async function listAllRequestsByStatus(
  status: RegistrationStatus,
  search: string,
): Promise<RegistrationListItem[]> {
  const pageSize = 100
  const firstPage = await listRegistrationRequests(buildListParams(status, search, 1, pageSize))
  const totalPages = Math.max(1, Math.ceil(firstPage.total / pageSize))
  if (totalPages <= 1) {
    return firstPage.items
  }
  const remaining = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) =>
      listRegistrationRequests(buildListParams(status, search, index + 2, pageSize)),
    ),
  )
  return [...firstPage.items, ...remaining.flatMap((response) => response.items)]
}

async function listInReviewRequests(
  search: string,
  page: number,
  pageSize: number,
): Promise<RegistrationListResponse> {
  const groupedItems = await Promise.all(
    IN_REVIEW_SOURCE_STATUSES.map((status) => listAllRequestsByStatus(status, search)),
  )
  const filtered = sortBySubmittedAtDesc(
    groupedItems.flat().filter((item) => item.claim?.status === 'active'),
  )
  const safePage = Math.max(page, 1)
  const safePageSize = Math.max(pageSize, 1)
  const start = (safePage - 1) * safePageSize
  const end = start + safePageSize

  return {
    items: filtered.slice(start, end),
    page: safePage,
    pageSize: safePageSize,
    total: filtered.length,
  }
}

function formatSubmittedAt(value: string | null): string {
  if (!value) return 'Unavailable'
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return 'Unavailable'
  }
}

function statusLabel(status: RegistrationStatus): string {
  switch (status) {
    case 'pending_review':
      return 'Pending Review'
    case 'pending_contract':
      return 'Pending Contract'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
    case 'archived':
      return 'Archived'
  }
}

function statusIcon(status: RegistrationStatus): JSX.Element {
  switch (status) {
    case 'pending_review':
      return <Clock3 className="size-3.5" aria-hidden="true" />
    case 'pending_contract':
      return <FileClock className="size-3.5" aria-hidden="true" />
    case 'approved':
      return <CheckCircle2 className="size-3.5" aria-hidden="true" />
    case 'rejected':
      return <CircleX className="size-3.5" aria-hidden="true" />
    case 'archived':
      return <Archive className="size-3.5" aria-hidden="true" />
  }
}

function statusClassName(status: RegistrationStatus): string {
  switch (status) {
    case 'pending_review':
      return 'border-amber-200 bg-amber-50 text-amber-700'
    case 'pending_contract':
      return 'border-sky-200 bg-sky-50 text-sky-700'
    case 'approved':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700'
    case 'rejected':
      return 'border-destructive/30 bg-destructive/10 text-destructive'
    case 'archived':
      return 'border-slate-200 bg-slate-50 text-slate-700'
  }
}

function escapeCsv(value: string): string {
  if (value.includes('"') || value.includes(',') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function requestsCsv(rows: RegistrationListItem[]): string {
  const header = [
    'University Name',
    'Acronym',
    'Registrant',
    'Registrant Email',
    'Date Submitted',
    'Status',
  ]
  const body = rows.map((item) => [
    item.universityName,
    acronymLabel(item.acronym),
    registrantDisplayName(item),
    item.registrant?.email ?? '',
    formatSubmittedAt(item.submittedAt),
    statusLabel(item.status),
  ])
  return [header, ...body].map((line) => line.map(escapeCsv).join(',')).join('\n')
}

function registrantDisplayName(item: {
  registrant?: { fullName?: string | null; email?: string | null }
}): string {
  const name = item.registrant?.fullName?.trim()
  if (name) {
    return name
  }
  const email = item.registrant?.email?.trim()
  return email || 'Registrant unavailable'
}

function acronymLabel(acronym: string | null | undefined): string {
  const resolvedAcronym = acronym?.trim()
  return resolvedAcronym ? resolvedAcronym : '—'
}

async function countInReviewRequests(status: RegistrationStatus): Promise<number> {
  const pageSize = 100
  const firstPage = await listRegistrationRequests({ status, page: 1, pageSize })
  let inReviewCount = firstPage.items.filter((item) => item.claim?.status === 'active').length
  const totalPages = Math.ceil(firstPage.total / pageSize)

  if (totalPages <= 1) {
    return inReviewCount
  }

  const remainingPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) =>
      listRegistrationRequests({
        status,
        page: index + 2,
        pageSize,
      }),
    ),
  )

  for (const response of remainingPages) {
    inReviewCount += response.items.filter((item) => item.claim?.status === 'active').length
  }

  return inReviewCount
}

export default function RequestsWorkbench(): JSX.Element {
  const queryClient = useQueryClient()
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState<RegistrationQueueFilter>('pending_review')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [selectedRequestIds, setSelectedRequestIds] = useState<number[]>([])
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 250)
  const isMobile = useIsMobile()

  const listQuery = useQuery({
    queryKey: [
      'super-admin',
      'registration-requests',
      statusFilter,
      debouncedSearch,
      page,
      pageSize,
    ],
    queryFn: () =>
      statusFilter === 'in_review'
        ? listInReviewRequests(debouncedSearch, page, pageSize)
        : listRegistrationRequests(buildListParams(statusFilter, debouncedSearch, page, pageSize)),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })

  const metricQueries = useQueries({
    queries: (['pending_review', 'pending_contract', 'approved'] as RegistrationStatus[]).map(
      (status) => ({
        queryKey: ['super-admin', 'registration-requests', 'metric', status],
        queryFn: () => listRegistrationRequests({ status, page: 1, pageSize: 1 }),
        staleTime: 30_000,
      }),
    ),
  })
  const inReviewMetricQuery = useQuery({
    queryKey: ['super-admin', 'registration-requests', 'metric', 'in_review'],
    queryFn: async () => {
      const [pendingReviewInReview, pendingContractInReview] = await Promise.all([
        countInReviewRequests('pending_review'),
        countInReviewRequests('pending_contract'),
      ])
      return pendingReviewInReview + pendingContractInReview
    },
    staleTime: 30_000,
  })

  const rows = listQuery.data?.items ?? EMPTY_REQUEST_ROWS
  const totalItems = listQuery.data?.total ?? 0
  const resolvedPageSize = listQuery.data?.pageSize ?? pageSize
  const totalPages =
    totalItems === 0 ? 0 : Math.max(1, Math.ceil(totalItems / Math.max(resolvedPageSize, 1)))
  const safePage = totalPages > 0 ? Math.min(Math.max(page, 1), totalPages) : 1
  const showUpdating = useDelayedFlag(listQuery.isFetching && Boolean(listQuery.data), 250)
  const hasSelection = selectedRequestIds.length > 0
  const selectedRows = rows.filter((item) => selectedRequestIds.includes(item.id))
  const selectedArchivableCount = selectedRows.filter((item) => item.status !== 'archived').length
  const selectedArchivedCount = selectedRows.length - selectedArchivableCount
  const allVisibleSelected =
    rows.length > 0 && rows.every((item) => selectedRequestIds.includes(item.id))
  const someVisibleSelected =
    !allVisibleSelected && rows.some((item) => selectedRequestIds.includes(item.id))

  const bulkArchiveMutation = useMutation({
    mutationFn: async (requestIds: number[]) => bulkArchiveRegistrationRequests(requestIds),
    onSuccess: async (result) => {
      const archivedCount = result.archived.length
      if (archivedCount > 0) {
        toast.success(
          `Archived ${archivedCount} registration request${archivedCount === 1 ? '' : 's'}.`,
        )
      } else {
        toast.error('Selected requests are already archived.')
      }
      setSelectedRequestIds([])
      await queryClient.invalidateQueries({ queryKey: ['super-admin', 'registration-requests'] })
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to archive selected registration requests.')
    },
  })

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, statusFilter])

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage)
    }
  }, [page, safePage])

  useEffect(() => {
    const visibleIds = new Set(rows.map((item) => item.id))
    setSelectedRequestIds((current) => {
      const next = current.filter((id) => visibleIds.has(id))
      return next.length === current.length ? current : next
    })
  }, [rows])

  const counts = {
    pendingReview: metricQueries[0].data?.total ?? 0,
    pendingContract: metricQueries[1].data?.total ?? 0,
    approved: metricQueries[2].data?.total ?? 0,
    inReview: inReviewMetricQuery.data ?? 0,
  }

  const metricCards: SuperAdminMetricCardDefinition[] = [
    {
      title: 'Pending Review',
      value: counts.pendingReview,
      icon: ClipboardCheck,
      accentClassName: 'bg-primary',
      iconContainerClassName: 'bg-primary/12',
      iconClassName: 'text-primary',
    },
    {
      title: 'Pending Contract',
      value: counts.pendingContract,
      icon: FileClock,
      accentClassName: 'bg-amber-500',
      iconContainerClassName: 'bg-amber-500/14',
      iconClassName: 'text-amber-600',
    },
    {
      title: 'Approved',
      value: counts.approved,
      icon: BadgeCheck,
      accentClassName: 'bg-emerald-500',
      iconContainerClassName: 'bg-emerald-500/12',
      iconClassName: 'text-emerald-600',
    },
    {
      title: 'In Review',
      value: counts.inReview,
      icon: Eye,
      accentClassName: 'bg-yellow-500',
      iconContainerClassName: 'bg-yellow-500/14',
      iconClassName: 'text-yellow-600',
    },
  ]

  const openDetail = (requestId: number) => {
    setSelectedRequestId(requestId)
    setDetailOpen(true)
  }

  const toggleSelectOne = (requestId: number, checked: boolean) => {
    setSelectedRequestIds((current) => {
      if (checked) {
        if (current.includes(requestId)) {
          return current
        }
        return [...current, requestId]
      }
      return current.filter((id) => id !== requestId)
    })
  }

  const toggleSelectAllVisible = (checked: boolean) => {
    const visibleIds = rows.map((item) => item.id)
    setSelectedRequestIds((current) => {
      if (checked) {
        return Array.from(new Set([...current, ...visibleIds]))
      }
      return current.filter((id) => !visibleIds.includes(id))
    })
  }

  const handleBulkExport = () => {
    if (selectedRows.length === 0) {
      return
    }
    const csv = requestsCsv(selectedRows)
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `registration-requests-${new Date().toISOString().slice(0, 10)}.csv`,
    )
  }

  const emptyTitle =
    statusFilter === 'pending_review' && debouncedSearch.length === 0
      ? 'No pending review requests'
      : statusFilter === 'in_review' && debouncedSearch.length === 0
        ? 'No in-review requests'
        : 'No registration requests found'
  const hasActiveFilters = debouncedSearch.length > 0 || statusFilter !== 'pending_review'

  return (
    <section className="space-y-6 lg:space-y-7" aria-label="University registration requests">
      <PageSectionIntro
        eyebrow="University Management"
        title="University Registration"
        description="Review university registration submissions and complete approval or rejection decisions."
        contentClassName="space-y-2"
      />

      <>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {metricQueries.some((query) => query.isLoading && !query.data) ||
          (inReviewMetricQuery.isLoading && inReviewMetricQuery.data === undefined)
            ? Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={`registration-metric-skeleton-${index}`}
                  className="rounded-2xl border border-border bg-card px-5 py-5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-3">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-10 w-16" />
                    </div>
                    <Skeleton className="size-11 rounded-lg" />
                  </div>
                </div>
              ))
            : metricCards.map((card) => (
                <SuperAdminMetricCard key={card.title} definition={card} />
              ))}
        </div>

        <div className="rounded-2xl border border-border bg-card px-4 py-4 shadow-sm sm:px-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-2xl">
              <label htmlFor="super-admin-registration-search" className="sr-only">
                Search by university name or registrant
              </label>
              <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="super-admin-registration-search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search by university name or registrant"
                className="pl-11"
              />
            </div>

            <div className="w-full lg:w-auto lg:min-w-[12rem]">
              <label htmlFor="super-admin-registration-status-filter" className="sr-only">
                Filter by status
              </label>
              <Select
                value={statusFilter}
                onValueChange={(value) => setStatusFilter(value as RegistrationQueueFilter)}
              >
                <SelectTrigger
                  id="super-admin-registration-status-filter"
                  className="w-full bg-background"
                >
                  <SelectValue placeholder="Filter by status" />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_FILTER_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {!isMobile && hasSelection ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/50 px-4 py-3">
            <div>
              <p className="text-sm font-medium">
                Selected {selectedRequestIds.length} request
                {selectedRequestIds.length === 1 ? '' : 's'}
              </p>
              <p className="text-sm leading-5 text-muted-foreground">
                {selectedArchivableCount} eligible for archive, {selectedArchivedCount} already
                archived.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={handleBulkExport}>
                <Download className="mr-2 size-4" aria-hidden="true" />
                Bulk export
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={bulkArchiveMutation.isPending || selectedArchivableCount === 0}
                onClick={() => bulkArchiveMutation.mutate(selectedRequestIds)}
              >
                {bulkArchiveMutation.isPending ? 'Archiving…' : 'Bulk archive'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedRequestIds([])}
              >
                Clear selection
              </Button>
            </div>
          </div>
        ) : null}

        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          {listQuery.isLoading && !listQuery.data ? (
            <div className="space-y-3 p-4" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={`registration-row-skeleton-${index}`}
                  className="grid grid-cols-12 items-center gap-3"
                >
                  <Skeleton className="col-span-3 h-4" />
                  <Skeleton className="col-span-3 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                </div>
              ))}
              <span className="sr-only">Loading university registration requests</span>
            </div>
          ) : listQuery.isError ? (
            <PageTableStateCard
              pageSize={pageSize}
              className="text-center text-sm text-destructive"
            >
              Unable to load university registration requests right now.
            </PageTableStateCard>
          ) : rows.length === 0 ? (
            <PageTableStateCard pageSize={resolvedPageSize}>
              <OperationalDataEmptyState
                title={emptyTitle}
                description={
                  hasActiveFilters
                    ? 'Clear search or filters to review more registration requests.'
                    : 'Wait for new university registration submissions to appear here.'
                }
                icon={<Search className="size-5" aria-hidden="true" />}
                actionLabel={hasActiveFilters ? 'Clear filters' : undefined}
                actionVariant="outline"
                onAction={
                  hasActiveFilters
                    ? () => {
                        setSearchInput('')
                        setStatusFilter('pending_review')
                      }
                    : undefined
                }
              />
            </PageTableStateCard>
          ) : isMobile ? (
            <div className="space-y-3 p-4" data-testid="registration-requests-mobile-list">
              {rows.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-border bg-background p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="font-semibold text-foreground">{item.universityName}</h3>
                      <p className="text-sm text-muted-foreground">
                        Acronym: {acronymLabel(item.acronym)}
                      </p>
                      <p className="text-sm text-foreground">{registrantDisplayName(item)}</p>
                      <p className="text-sm text-muted-foreground">
                        {item.registrant?.email ?? '—'}
                      </p>
                    </div>
                    <Badge variant="outline" className={statusClassName(item.status)}>
                      {statusIcon(item.status)}
                      {statusLabel(item.status)}
                    </Badge>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">
                    Submitted {formatSubmittedAt(item.submittedAt)}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="mt-4 w-full cursor-pointer justify-start text-primary hover:bg-primary/10 hover:text-primary"
                    onClick={() => openDetail(item.id)}
                  >
                    <Eye className="mr-2 size-4" aria-hidden="true" />
                    View details
                  </Button>
                </article>
              ))}
            </div>
          ) : (
            <Table className="table-fixed" aria-label="University registration requests">
              <TableHeader className="bg-primary/5">
                <TableRow>
                  <TableHead className="w-[5%] px-4 py-3 text-center">
                    <Checkbox
                      aria-label="Select all visible registration requests"
                      checked={allVisibleSelected}
                      ref={(input) => {
                        if (input) {
                          input.indeterminate = someVisibleSelected
                        }
                      }}
                      onChange={(event) => toggleSelectAllVisible(event.target.checked)}
                    />
                  </TableHead>
                  <TableHead className="w-[29%] px-4 py-3">University Name</TableHead>
                  <TableHead className="w-[8%] px-4 py-3">Acronym</TableHead>
                  <TableHead className="w-[20%] px-4 py-3">Registrant</TableHead>
                  <TableHead className="w-[15%] px-4 py-3">Date Submitted</TableHead>
                  <TableHead className="w-[11%] px-4 py-3">Status</TableHead>
                  <TableHead className="w-[12%] px-4 py-3 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((item) => (
                  <TableRow
                    key={item.id}
                    data-state={selectedRequestIds.includes(item.id) ? 'selected' : undefined}
                  >
                    <TableCell className="px-4 py-4 text-center">
                      <Checkbox
                        aria-label={`Select ${item.universityName}`}
                        checked={selectedRequestIds.includes(item.id)}
                        onChange={(event) => toggleSelectOne(item.id, event.target.checked)}
                      />
                    </TableCell>
                    <TableCell className="px-4 py-4 text-sm font-semibold text-foreground">
                      {item.universityName}
                    </TableCell>
                    <TableCell className="px-4 py-4 text-sm text-muted-foreground">
                      {acronymLabel(item.acronym)}
                    </TableCell>
                    <TableCell className="px-4 py-4 text-sm text-foreground">
                      <div className="space-y-1">
                        <p className="font-medium">{registrantDisplayName(item)}</p>
                        <p className="text-muted-foreground">{item.registrant?.email ?? '—'}</p>
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-4 text-sm text-muted-foreground">
                      <time dateTime={item.submittedAt ?? undefined}>
                        {formatSubmittedAt(item.submittedAt)}
                      </time>
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Badge variant="outline" className={statusClassName(item.status)}>
                        {statusIcon(item.status)}
                        {statusLabel(item.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 py-4 text-right">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`View details for ${item.universityName}`}
                        className="size-8 cursor-pointer text-primary hover:bg-primary/10 hover:text-primary"
                        onClick={() => openDetail(item.id)}
                      >
                        <Eye className="size-4" aria-hidden="true" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {PageTableFillerRows({
                  colSpan: 7,
                  rowCount: rows.length,
                  pageSize: resolvedPageSize,
                })}
              </TableBody>
            </Table>
          )}

          {rows.length > 0 ? (
            <div className="border-t border-border bg-background px-4 py-3">
              <TablePagination
                pagination={{
                  page: safePage,
                  pageSize: resolvedPageSize,
                  totalItems,
                  totalPages,
                }}
                onPageChange={setPage}
                onPageSizeChange={(nextPageSize) => {
                  setPageSize(nextPageSize)
                  setPage(1)
                }}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                isUpdating={showUpdating}
                disabled={listQuery.isLoading && !listQuery.data}
              />
            </div>
          ) : null}
        </div>
      </>

      <RequestDetailModal
        requestId={selectedRequestId}
        open={detailOpen}
        onClose={() => {
          setDetailOpen(false)
          setSelectedRequestId(null)
        }}
      />
    </section>
  )
}
