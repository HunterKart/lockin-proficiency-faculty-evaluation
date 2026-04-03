import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { CheckCircle2, CircleX, Clock3, Eye, FileCheck2, Search } from 'lucide-react'

import {
  listRegistrationRequests,
  type ListRegistrationRequestsParams,
  type RegistrationQueryStatus,
  type RegistrationStatus,
} from '@/api/admin/registration'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination } from '@/components/common/TablePagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import RequestDetailModal from '@/features/super-admin/registration/request-detail-modal'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useIsMobile } from '@/hooks/use-mobile'

type RegistrationQueueFilter = RegistrationQueryStatus

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const STATUS_FILTER_OPTIONS: Array<{ value: RegistrationQueueFilter; label: string }> = [
  { value: 'pending_review', label: 'Pending review' },
  { value: 'pending_contract', label: 'Pending contract' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
]

function buildListParams(
  filter: RegistrationQueueFilter,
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
      return 'Pending review'
    case 'pending_contract':
      return 'Pending contract'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
  }
}

function statusIcon(status: RegistrationStatus): JSX.Element {
  switch (status) {
    case 'pending_review':
      return <Clock3 className="size-3.5" aria-hidden="true" />
    case 'pending_contract':
      return <FileCheck2 className="size-3.5" aria-hidden="true" />
    case 'approved':
      return <CheckCircle2 className="size-3.5" aria-hidden="true" />
    case 'rejected':
      return <CircleX className="size-3.5" aria-hidden="true" />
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
  }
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

export default function RequestsWorkbench(): JSX.Element {
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState<RegistrationQueueFilter>('pending_review')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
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
      listRegistrationRequests(buildListParams(statusFilter, debouncedSearch, page, pageSize)),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })

  const metricQueries = useQueries({
    queries: (
      ['pending_review', 'pending_contract', 'approved', 'rejected'] as RegistrationStatus[]
    ).map((status) => ({
      queryKey: ['super-admin', 'registration-requests', 'metric', status],
      queryFn: () => listRegistrationRequests({ status, page: 1, pageSize: 1 }),
      staleTime: 30_000,
    })),
  })

  const rows = listQuery.data?.items ?? []
  const totalItems = listQuery.data?.total ?? 0
  const totalPages = totalItems === 0 ? 0 : Math.max(1, Math.ceil(totalItems / pageSize))
  const safePage = totalPages > 0 ? Math.min(Math.max(page, 1), totalPages) : 1
  const showUpdating = useDelayedFlag(listQuery.isFetching && Boolean(listQuery.data), 250)

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, statusFilter])

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage)
    }
  }, [page, safePage])

  const counts = useMemo(
    () => ({
      pendingReview: metricQueries[0].data?.total ?? 0,
      pendingContract: metricQueries[1].data?.total ?? 0,
      approved: metricQueries[2].data?.total ?? 0,
      rejected: metricQueries[3].data?.total ?? 0,
    }),
    [metricQueries],
  )

  const openDetail = (requestId: number) => {
    setSelectedRequestId(requestId)
    setDetailOpen(true)
  }

  const emptyTitle =
    statusFilter === 'pending_review' && debouncedSearch.length === 0
      ? 'No pending review requests'
      : 'No registration requests found'

  return (
    <section className="space-y-6" aria-label="University registration requests">
      <PageSectionIntro
        title="University Registration"
        description="Review university registration submissions and complete approval or rejection decisions."
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {metricQueries.some((query) => query.isLoading && !query.data)
          ? Array.from({ length: 4 }).map((_, index) => (
              <div
                key={`registration-metric-skeleton-${index}`}
                className="rounded-xl border border-border bg-card p-5"
              >
                <Skeleton className="h-4 w-24" />
                <Skeleton className="mt-4 h-8 w-16" />
              </div>
            ))
          : [
              { label: 'Pending review', value: counts.pendingReview },
              { label: 'Pending contract', value: counts.pendingContract },
              { label: 'Approved', value: counts.approved },
              { label: 'Rejected', value: counts.rejected },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-border bg-card p-5">
                <p className="text-sm text-muted-foreground">{item.label}</p>
                <p className="mt-3 text-3xl font-semibold text-foreground">{item.value}</p>
              </div>
            ))}
      </div>

      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full max-w-xl">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by university or registrant"
              className="pl-10"
              aria-label="Search registration requests"
            />
          </div>
          <div className="w-full lg:w-56">
            <Select
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value as RegistrationQueueFilter)}
            >
              <SelectTrigger aria-label="Filter by status">
                <SelectValue />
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

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {listQuery.isLoading && !listQuery.data ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={`registration-row-skeleton-${index}`} className="grid grid-cols-12 gap-4">
                <Skeleton className="col-span-3 h-4" />
                <Skeleton className="col-span-3 h-4" />
                <Skeleton className="col-span-3 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-1 h-4" />
              </div>
            ))}
          </div>
        ) : listQuery.isError ? (
          <div className="p-6 text-sm text-destructive">
            Unable to load university registration requests right now.
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center">
            <h3 className="text-lg font-semibold text-foreground">{emptyTitle}</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              Adjust the current filters or wait for new submissions.
            </p>
          </div>
        ) : isMobile ? (
          <div className="space-y-3 p-4">
            {rows.map((item) => (
              <article key={item.id} className="rounded-xl border border-border bg-background p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-foreground">{item.universityName}</h3>
                    <p className="text-sm text-muted-foreground">{registrantDisplayName(item)}</p>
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
                  variant="outline"
                  size="sm"
                  className="mt-4 w-full"
                  onClick={() => openDetail(item.id)}
                >
                  <Eye className="mr-2 size-4" aria-hidden="true" />
                  View
                </Button>
              </article>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-muted/40">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">
                    University name
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">
                    Registrant
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">
                    Date submitted
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">
                    Status
                  </th>
                  <th className="px-5 py-3 text-right text-xs font-medium text-muted-foreground">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-background">
                {rows.map((item) => (
                  <tr key={item.id}>
                    <td className="px-5 py-4 align-top">
                      <div className="font-medium text-foreground">{item.universityName}</div>
                    </td>
                    <td className="px-5 py-4 align-top">
                      <div className="font-medium text-foreground">
                        {registrantDisplayName(item)}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {item.registrant?.email ?? '—'}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm text-muted-foreground align-top">
                      {formatSubmittedAt(item.submittedAt)}
                    </td>
                    <td className="px-5 py-4 align-top">
                      <Badge variant="outline" className={statusClassName(item.status)}>
                        {statusIcon(item.status)}
                        {statusLabel(item.status)}
                      </Badge>
                    </td>
                    <td className="px-5 py-4 text-right align-top">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openDetail(item.id)}
                      >
                        <Eye className="mr-2 size-4" aria-hidden="true" />
                        View
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-border px-4 py-3">
          <TablePagination
            pagination={{
              page: safePage,
              pageSize,
              totalItems,
              totalPages,
            }}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            isUpdating={showUpdating}
            disabled={listQuery.isLoading && !listQuery.data}
          />
        </div>
      </div>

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
