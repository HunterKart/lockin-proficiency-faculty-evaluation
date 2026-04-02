import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, CheckCircle2, CircleX, Clock3, Eye, Search } from 'lucide-react'

import {
  listRegistrationRequests,
  type ListRegistrationRequestsParams,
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
import SuperAdminMetricCard, {
  type SuperAdminMetricCardDefinition,
} from '@/features/super-admin/SuperAdminMetricCard'
import RequestDetailModal from '@/features/super-admin/registration/request-detail-modal'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'

type RegistrationQueueFilter = 'all' | RegistrationStatus

type RegistrationMetricCardDefinition = SuperAdminMetricCardDefinition

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const METRIC_QUERY_PAGE_SIZE = 1
const STATUS_FILTER_OPTIONS: Array<{ value: RegistrationQueueFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'submitted', label: 'Pending' },
  { value: 'in_review', label: 'In Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
]

function buildListParams(
  filter: RegistrationQueueFilter,
  search: string,
  page: number,
  pageSize: number,
): ListRegistrationRequestsParams {
  const params: ListRegistrationRequestsParams = {
    page,
    pageSize,
  }

  if (search.length > 0) {
    params.search = search
  }

  if (filter === 'submitted' || filter === 'in_review') {
    params.status = filter
  } else if (filter === 'approved' || filter === 'rejected') {
    params.status = 'completed'
    params.decision = filter
  }

  return params
}

function formatRequestedDate(value: string | null): string {
  if (!value) return '—'
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: '2-digit',
      year: 'numeric',
    }).format(new Date(value))
  } catch {
    return '—'
  }
}

function formatStatusLabel(status: RegistrationStatus): string {
  switch (status) {
    case 'submitted':
      return 'Pending'
    case 'in_review':
      return 'In Review'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
    default:
      return status
  }
}

function getStatusBadgeClassName(status: RegistrationStatus): string {
  switch (status) {
    case 'submitted':
      return 'border-amber-200 bg-amber-50 text-amber-700'
    case 'in_review':
      return 'border-primary/30 bg-primary/10 text-primary'
    case 'approved':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700'
    case 'rejected':
      return 'border-destructive/30 bg-destructive/10 text-destructive'
    default:
      return 'border-border bg-muted/30 text-muted-foreground'
  }
}

function getStatusIcon(status: RegistrationStatus): JSX.Element {
  switch (status) {
    case 'submitted':
      return <Clock3 className="size-3.5" aria-hidden="true" />
    case 'in_review':
      return <Eye className="size-3.5" aria-hidden="true" />
    case 'approved':
      return <CheckCircle2 className="size-3.5" aria-hidden="true" />
    case 'rejected':
      return <CircleX className="size-3.5" aria-hidden="true" />
    default:
      return <Clock3 className="size-3.5" aria-hidden="true" />
  }
}

function getRowAction(status: RegistrationStatus): {
  label: 'Review' | 'View'
  variant: 'default' | 'ghost'
} {
  if (status === 'submitted' || status === 'in_review') {
    return {
      label: 'Review',
      variant: 'default',
    }
  }

  return {
    label: 'View',
    variant: 'ghost',
  }
}

export default function RequestsWorkbench(): JSX.Element {
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState<RegistrationQueueFilter>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const queryClient = useQueryClient()
  const isMobile = useIsMobile()
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 250)

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: [
      'super-admin',
      'registration-requests',
      'list',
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

  const [approvedMetricQuery, pendingMetricQuery, inReviewMetricQuery] = useQueries({
    queries: [
      {
        queryKey: ['super-admin', 'registration-requests', 'metric', 'approved'],
        queryFn: () =>
          listRegistrationRequests({
            status: 'completed',
            decision: 'approved',
            page: 1,
            pageSize: METRIC_QUERY_PAGE_SIZE,
          }),
        staleTime: 30_000,
      },
      {
        queryKey: ['super-admin', 'registration-requests', 'metric', 'submitted'],
        queryFn: () =>
          listRegistrationRequests({
            status: 'submitted',
            page: 1,
            pageSize: METRIC_QUERY_PAGE_SIZE,
          }),
        staleTime: 30_000,
      },
      {
        queryKey: ['super-admin', 'registration-requests', 'metric', 'in-review'],
        queryFn: () =>
          listRegistrationRequests({
            status: 'in_review',
            page: 1,
            pageSize: METRIC_QUERY_PAGE_SIZE,
          }),
        staleTime: 30_000,
      },
    ],
  })

  const rows = data?.items ?? []
  const totalItems = data?.total ?? 0
  const resolvedPageSize = data?.pageSize ?? pageSize
  const totalPages = totalItems === 0 ? 0 : Math.max(1, Math.ceil(totalItems / resolvedPageSize))
  const safePage = totalPages > 0 ? Math.min(Math.max(1, page), totalPages) : 1
  const showUpdating = useDelayedFlag(isFetching && Boolean(data), 250)
  const showInitialLoading = isLoading && !data
  const showMetricLoading = [approvedMetricQuery, pendingMetricQuery, inReviewMetricQuery].some(
    (query) => query.isLoading && !query.data,
  )

  const approvedCount = approvedMetricQuery.data?.total ?? 0
  const pendingCount = pendingMetricQuery.data?.total ?? 0
  const inReviewCount = inReviewMetricQuery.data?.total ?? 0
  const totalUniversities = approvedCount + pendingCount + inReviewCount
  const hasActiveFilters = statusFilter !== 'all' || searchInput.trim().length > 0
  const emptyStateTitle = hasActiveFilters
    ? 'No registration requests found'
    : 'All caught up!'
  const emptyStateDescription = hasActiveFilters
    ? 'No university applications match your current search or filter criteria.'
    : 'No registration requests to review right now.'

  const metricCards: RegistrationMetricCardDefinition[] = useMemo(
    () => [
      {
        title: 'Total Universities',
        value: totalUniversities,
        icon: Building2,
        accentClassName: 'bg-primary',
        iconContainerClassName: 'bg-primary/12',
        iconClassName: 'text-primary',
      },
      {
        title: 'Approved Requests',
        value: approvedCount,
        icon: CheckCircle2,
        accentClassName: 'bg-emerald-500',
        iconContainerClassName: 'bg-emerald-500/12',
        iconClassName: 'text-emerald-600',
      },
      {
        title: 'Pending Requests',
        value: pendingCount,
        icon: Clock3,
        accentClassName: 'bg-amber-500',
        iconContainerClassName: 'bg-amber-500/14',
        iconClassName: 'text-amber-600',
      },
      {
        title: 'In Review',
        value: inReviewCount,
        icon: Eye,
        accentClassName: 'bg-primary',
        iconContainerClassName: 'bg-primary/12',
        iconClassName: 'text-primary',
      },
    ],
    [approvedCount, inReviewCount, pendingCount, totalUniversities],
  )

  const summaryText =
    totalItems === 0
      ? 'Showing 0 results'
      : `Showing ${(safePage - 1) * resolvedPageSize + 1} to ${Math.min(
          (safePage - 1) * resolvedPageSize + rows.length,
          totalItems,
        )} of ${totalItems} results`

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, statusFilter])

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage)
    }
  }, [page, safePage])

  const openDetail = (id: number) => {
    setSelectedRequestId(id)
    setIsDetailOpen(true)
  }

  const closeDetail = () => {
    setSelectedRequestId(null)
    setIsDetailOpen(false)
  }

  const clearFilters = () => {
    setSearchInput('')
    setStatusFilter('all')
  }

  return (
    <section aria-label="University registration" className="space-y-6 lg:space-y-7">
      <PageSectionIntro
        eyebrow="University Management"
        title="University Registration"
        description="Review incoming and pending university applications."
        contentClassName="space-y-2"
      />

      {showInitialLoading ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={`registration-kpi-skeleton-${index}`}
                className="rounded-2xl border border-border bg-card px-5 py-5 shadow-sm"
              >
                <div className="space-y-4">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-10 w-20" />
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-border bg-card px-4 py-4 shadow-sm">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <Skeleton className="h-11 w-full max-w-xl" />
              <Skeleton className="h-11 w-full xl:w-48" />
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="space-y-3" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={`registration-request-skeleton-row-${index}`}
                  className="grid grid-cols-12 items-center gap-3"
                >
                  <Skeleton className="col-span-4 h-4" />
                  <Skeleton className="col-span-1 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-3 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                </div>
              ))}
            </div>
            <span className="sr-only">Loading university registration requests</span>
          </div>
        </>
      ) : isError ? (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-6 text-sm text-destructive">
          We couldn&apos;t load the university registration queue right now. Please try again.
        </div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {showMetricLoading
              ? Array.from({ length: 4 }).map((_, index) => (
                  <div
                    key={`registration-metric-loading-${index}`}
                    className="rounded-2xl border border-border bg-card px-5 py-5 shadow-sm"
                  >
                    <div className="space-y-4">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-10 w-20" />
                    </div>
                  </div>
                ))
              : metricCards.map((card) => (
                  <SuperAdminMetricCard key={card.title} definition={card} />
                ))}
          </div>

          <div className="rounded-2xl border border-border bg-card px-4 py-4 shadow-sm sm:px-5">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="relative w-full max-w-2xl">
                <label htmlFor="super-admin-registration-search" className="sr-only">
                  Search by university name
                </label>
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="super-admin-registration-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search by university name"
                  className="pl-11"
                />
              </div>

              <div className="w-full xl:w-auto xl:min-w-[12rem]">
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

          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            {rows.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <h3 className="text-lg font-semibold text-foreground">{emptyStateTitle}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{emptyStateDescription}</p>
                {hasActiveFilters ? (
                  <Button type="button" variant="outline" className="mt-5" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : null}
              </div>
            ) : isMobile ? (
              <div className="space-y-3 p-4" data-testid="registration-requests-mobile-list">
                {rows.map((item) => {
                  const action = getRowAction(item.status)

                  return (
                    <article
                      key={item.id}
                      className="rounded-2xl border border-border bg-background p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <h3 className="text-base font-semibold text-foreground">
                            {item.universityName}
                          </h3>
                          <p className="text-sm text-muted-foreground">{item.acronym}</p>
                        </div>
                        <Badge variant="outline" className={getStatusBadgeClassName(item.status)}>
                          {getStatusIcon(item.status)}
                          {formatStatusLabel(item.status)}
                        </Badge>
                      </div>

                      <div className="mt-4 space-y-1 text-sm text-muted-foreground">
                        <p>Requested {formatRequestedDate(item.requestedAt)}</p>
                      </div>

                      <Button
                        type="button"
                        className="mt-4 w-full cursor-pointer"
                        size="sm"
                        variant={action.variant === 'default' ? 'default' : 'outline'}
                        onClick={() => openDetail(item.id)}
                      >
                        {action.variant === 'ghost' ? (
                          <Eye className="mr-2 size-4" aria-hidden="true" />
                        ) : null}
                        {action.label}
                      </Button>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table
                  className="min-w-full divide-y divide-border"
                  aria-label="University registration requests"
                >
                  <thead className="bg-primary/5">
                    <tr>
                      <th
                        scope="col"
                        className="px-5 py-3 text-left text-xs font-semibold text-primary"
                      >
                        University Name
                      </th>
                      <th
                        scope="col"
                        className="px-5 py-3 text-left text-xs font-semibold text-primary"
                      >
                        Acronym
                      </th>
                      <th
                        scope="col"
                        className="px-5 py-3 text-left text-xs font-semibold text-primary"
                      >
                        Date Requested
                      </th>
                      <th
                        scope="col"
                        className="px-5 py-3 text-left text-xs font-semibold text-primary"
                      >
                        Status
                      </th>
                      <th
                        scope="col"
                        className="px-5 py-3 text-right text-xs font-semibold text-primary"
                      >
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-background">
                    {rows.map((item) => {
                      const action = getRowAction(item.status)

                      return (
                        <tr
                          key={item.id}
                          className="transition-colors duration-150 hover:bg-muted/30"
                        >
                          <td className="px-5 py-4 text-sm font-semibold text-foreground">
                            <div className="max-w-[26rem] whitespace-normal leading-6">
                              {item.universityName}
                            </div>
                          </td>
                          <td className="px-5 py-4 text-sm font-medium text-muted-foreground">
                            {item.acronym}
                          </td>
                          <td className="px-5 py-4 text-sm text-muted-foreground">
                            <time dateTime={item.requestedAt ?? undefined}>
                              {formatRequestedDate(item.requestedAt)}
                            </time>
                          </td>
                          <td className="px-5 py-4">
                            <Badge
                              variant="outline"
                              className={getStatusBadgeClassName(item.status)}
                            >
                              {getStatusIcon(item.status)}
                              {formatStatusLabel(item.status)}
                            </Badge>
                          </td>
                          <td className="px-5 py-4 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant={action.variant}
                              aria-label={`${action.label} ${item.universityName}`}
                              className={cn(
                                'cursor-pointer',
                                action.variant === 'ghost'
                                  ? 'text-primary hover:bg-primary/10 hover:text-primary'
                                  : '',
                              )}
                              onClick={() => openDetail(item.id)}
                            >
                              {action.variant === 'ghost' ? (
                                <Eye className="mr-2 size-4" aria-hidden="true" />
                              ) : null}
                              {action.label}
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {rows.length > 0 ? (
              <div className="border-t border-border bg-background px-4 py-4 sm:px-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <p className="text-sm text-muted-foreground">{summaryText}</p>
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
                    className="lg:min-w-[34rem]"
                  />
                </div>
              </div>
            ) : null}
          </div>
        </>
      )}

      <RequestDetailModal
        requestId={selectedRequestId}
        open={isDetailOpen}
        onClose={closeDetail}
        onActionComplete={() =>
          queryClient
            .invalidateQueries({
              queryKey: ['super-admin', 'registration-requests'],
              exact: false,
            })
            .catch(() => {})
        }
      />
    </section>
  )
}
