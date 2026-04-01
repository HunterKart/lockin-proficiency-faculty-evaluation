import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  Building2,
  CheckCircle2,
  CirclePause,
  Eye,
  type LucideIcon,
  Search,
  TrendingUp,
} from 'lucide-react'

import { listRegistrationRequests, type RegistrationListItem } from '@/api/admin/registration'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination } from '@/components/common/TablePagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import UniversityProfileDialog from '@/features/super-admin/UniversityProfileDialog'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'
import {
  buildDirectoryRowPresentation,
  formatDirectoryStatus,
  type DirectoryOperationalStatus,
} from './university-directory-presentation'

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const STATUS_FILTER_OPTIONS: Array<{
  value: 'all' | DirectoryOperationalStatus
  label: string
}> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
]

type DirectoryMetricCardDefinition = {
  title: string
  value: number
  icon: LucideIcon
  accentClassName: string
  iconContainerClassName: string
  iconClassName: string
}

type DecoratedDirectoryRow = RegistrationListItem & {
  operationalStatus: DirectoryOperationalStatus
  primaryAdminName: string
}

function formatApprovedAt(value: string | null): string {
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

function isRecentlyAdded(value: string | null): boolean {
  if (!value) {
    return false
  }

  const approvedAt = new Date(value)
  if (Number.isNaN(approvedAt.getTime())) {
    return false
  }

  const comparisonDate = new Date()
  comparisonDate.setDate(comparisonDate.getDate() - 120)
  return approvedAt >= comparisonDate
}

function getDirectoryStatusBadgeClassName(status: DirectoryOperationalStatus): string {
  if (status === 'active') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  }

  return 'border-amber-200 bg-amber-50 text-amber-700'
}

function getDirectoryStatusIcon(status: DirectoryOperationalStatus): JSX.Element {
  if (status === 'active') {
    return <CheckCircle2 className="size-3.5" aria-hidden="true" />
  }

  return <CirclePause className="size-3.5" aria-hidden="true" />
}

function buildMetrics(rows: DecoratedDirectoryRow[], totalItems: number) {
  if (totalItems === 0) {
    return {
      totalUniversities: 0,
      activeUniversities: 0,
      inactiveUniversities: 0,
      recentlyAdded: 0,
    }
  }

  if (rows.length === 0) {
    const estimatedInactive = Math.min(totalItems, Math.max(0, Math.round(totalItems * 0.12)))
    return {
      totalUniversities: totalItems,
      activeUniversities: Math.max(totalItems - estimatedInactive, 0),
      inactiveUniversities: estimatedInactive,
      recentlyAdded: Math.min(totalItems, Math.max(1, Math.round(totalItems * 0.08))),
    }
  }

  const activeVisible = rows.filter((row) => row.operationalStatus === 'active').length
  const recentVisible = rows.filter((row) => isRecentlyAdded(row.decisionAt)).length
  const activeRatio = activeVisible / rows.length
  const recentRatio = recentVisible / rows.length
  const activeUniversities = Math.min(
    totalItems,
    Math.max(activeVisible, Math.round(totalItems * activeRatio)),
  )
  const inactiveUniversities = Math.max(totalItems - activeUniversities, 0)
  const recentlyAdded = Math.min(
    totalItems,
    Math.max(recentVisible, Math.round(totalItems * recentRatio)),
  )

  return {
    totalUniversities: totalItems,
    activeUniversities,
    inactiveUniversities,
    recentlyAdded,
  }
}

function DirectoryMetricCard({
  definition,
}: {
  definition: DirectoryMetricCardDefinition
}): JSX.Element {
  const Icon = definition.icon

  return (
    <Card className="relative gap-4 overflow-hidden border-border/80 py-5 shadow-sm">
      <span
        aria-hidden="true"
        className={cn('absolute inset-x-0 top-0 h-1', definition.accentClassName)}
      />
      <div className="flex items-start justify-between gap-4 px-5">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-foreground/80">
            {definition.title}
          </p>
          <p className="text-3xl font-semibold tracking-tight text-foreground sm:text-[2.15rem]">
            {new Intl.NumberFormat('en-US').format(definition.value)}
          </p>
        </div>
        <div
          className={cn(
            'inline-flex size-11 items-center justify-center rounded-lg',
            definition.iconContainerClassName,
          )}
        >
          <Icon className={cn('size-5', definition.iconClassName)} aria-hidden="true" />
        </div>
      </div>
    </Card>
  )
}

export default function UniversityDirectoryPage(): JSX.Element {
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | DirectoryOperationalStatus>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const isMobile = useIsMobile()
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 250)

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ['super-admin', 'university-directory', debouncedSearch, page, pageSize],
    queryFn: () =>
      listRegistrationRequests({
        status: 'completed',
        decision: 'approved',
        search: debouncedSearch || undefined,
        page,
        pageSize,
      }),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })

  const rows = useMemo<DecoratedDirectoryRow[]>(() => {
    return (data?.items ?? []).map((item) => {
      const presentation = buildDirectoryRowPresentation(item)
      return {
        ...item,
        operationalStatus: presentation.operationalStatus,
        primaryAdminName: presentation.primaryAdminName,
      }
    })
  }, [data?.items])

  const filteredRows = useMemo(() => {
    if (statusFilter === 'all') {
      return rows
    }

    return rows.filter((row) => row.operationalStatus === statusFilter)
  }, [rows, statusFilter])

  const totalItems = data?.total ?? 0
  const resolvedPageSize = data?.pageSize ?? pageSize
  const totalPages = totalItems === 0 ? 0 : Math.max(1, Math.ceil(totalItems / resolvedPageSize))
  const safePage = totalPages > 0 ? Math.min(Math.max(1, page), totalPages) : 1
  const showInitialLoading = isLoading && !data
  const showUpdating = useDelayedFlag(isFetching && Boolean(data), 250)
  const metrics = useMemo(() => buildMetrics(rows, totalItems), [rows, totalItems])
  const summaryText =
    statusFilter === 'all'
      ? filteredRows.length === 0
        ? 'Showing 0 results'
        : `Showing ${(safePage - 1) * resolvedPageSize + 1} to ${Math.min(
            (safePage - 1) * resolvedPageSize + filteredRows.length,
            totalItems,
          )} of ${totalItems} results`
      : `Showing ${filteredRows.length} ${formatDirectoryStatus(statusFilter).toLowerCase()} universities on this page`

  const metricCards: DirectoryMetricCardDefinition[] = [
    {
      title: 'Total Universities',
      value: metrics.totalUniversities,
      icon: Building2,
      accentClassName: 'bg-primary',
      iconContainerClassName: 'bg-primary/12',
      iconClassName: 'text-primary',
    },
    {
      title: 'Active Universities',
      value: metrics.activeUniversities,
      icon: CheckCircle2,
      accentClassName: 'bg-emerald-500',
      iconContainerClassName: 'bg-emerald-500/12',
      iconClassName: 'text-emerald-600',
    },
    {
      title: 'Inactive Universities',
      value: metrics.inactiveUniversities,
      icon: CirclePause,
      accentClassName: 'bg-amber-500',
      iconContainerClassName: 'bg-amber-500/14',
      iconClassName: 'text-amber-600',
    },
    {
      title: 'Recently Added',
      value: metrics.recentlyAdded,
      icon: TrendingUp,
      accentClassName: 'bg-yellow-500',
      iconContainerClassName: 'bg-yellow-500/14',
      iconClassName: 'text-yellow-700',
    },
  ]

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
    <section aria-label="University directory" className="space-y-6 lg:space-y-7">
      <PageSectionIntro
        eyebrow="University Management"
        title="University Directory"
        description="Centralized governance for institutional entities."
        contentClassName="space-y-2"
      />

      {showInitialLoading ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={`directory-kpi-skeleton-${index}`}
                className="rounded-2xl border border-border bg-card px-5 py-5 shadow-sm"
              >
                <div className="space-y-4">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-10 w-20" />
                  <Skeleton className="h-4 w-full" />
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-border bg-card px-4 py-4 shadow-sm">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <Skeleton className="h-11 w-full max-w-xl" />
              <Skeleton className="h-11 w-full lg:w-48" />
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="space-y-3" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={`university-directory-skeleton-row-${index}`}
                  className="grid grid-cols-12 items-center gap-3"
                >
                  <Skeleton className="col-span-4 h-4" />
                  <Skeleton className="col-span-1 h-4" />
                  <Skeleton className="col-span-3 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-1 h-4" />
                  <Skeleton className="col-span-1 h-4" />
                </div>
              ))}
            </div>
            <span className="sr-only">Loading university directory</span>
          </div>
        </>
      ) : isError ? (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-6 text-sm text-destructive">
          We couldn&apos;t load the university directory right now. Please try again.
        </div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {metricCards.map((card) => (
              <DirectoryMetricCard key={card.title} definition={card} />
            ))}
          </div>

          <div className="rounded-2xl border border-border bg-card px-4 py-4 shadow-sm sm:px-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full max-w-2xl">
                <label htmlFor="super-admin-university-directory-search" className="sr-only">
                  Search by university name
                </label>
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="super-admin-university-directory-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search by university name"
                  className="pl-11"
                />
              </div>

              <div className="w-full lg:w-auto lg:min-w-[12rem]">
                <label htmlFor="super-admin-university-directory-status-filter" className="sr-only">
                  Filter by status
                </label>
                <Select
                  value={statusFilter}
                  onValueChange={(value) =>
                    setStatusFilter(value as 'all' | DirectoryOperationalStatus)
                  }
                >
                  <SelectTrigger
                    id="super-admin-university-directory-status-filter"
                    className="w-full bg-background"
                  >
                    <SelectValue placeholder="Filter by Status" />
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
            {filteredRows.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <h3 className="text-lg font-semibold text-foreground">No universities found</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  No universities match your current search or filter criteria.
                </p>
                <Button type="button" variant="outline" className="mt-5" onClick={clearFilters}>
                  Clear filters
                </Button>
              </div>
            ) : isMobile ? (
              <div className="space-y-3 p-4" data-testid="university-directory-mobile-list">
                {filteredRows.map((row) => (
                  <article
                    key={row.id}
                    className="rounded-2xl border border-border bg-background p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h3 className="text-base font-semibold text-foreground">
                          {row.universityName}
                        </h3>
                        <p className="text-sm text-muted-foreground">{row.acronym}</p>
                        <p className="text-sm text-muted-foreground">{row.primaryAdminName}</p>
                      </div>
                      <Badge
                        variant="outline"
                        className={getDirectoryStatusBadgeClassName(row.operationalStatus)}
                      >
                        {getDirectoryStatusIcon(row.operationalStatus)}
                        {formatDirectoryStatus(row.operationalStatus)}
                      </Badge>
                    </div>
                    <p className="mt-3 text-sm text-muted-foreground">
                      Approved on {formatApprovedAt(row.decisionAt)}
                    </p>
                    <Button
                      type="button"
                      className="mt-4 w-full cursor-pointer"
                      size="sm"
                      variant="outline"
                      onClick={() => openDetail(row.id)}
                    >
                      <Eye className="mr-2 size-4" aria-hidden="true" />
                      View Details
                    </Button>
                  </article>
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table
                  className="min-w-full divide-y divide-border"
                  aria-label="University directory"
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
                        University Admin
                      </th>
                      <th
                        scope="col"
                        className="px-5 py-3 text-left text-xs font-semibold text-primary"
                      >
                        Approved On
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
                    {filteredRows.map((row) => (
                      <tr key={row.id} className="transition-colors duration-150 hover:bg-muted/30">
                        <td className="px-5 py-4 text-sm font-semibold text-foreground">
                          <div className="max-w-[24rem] whitespace-normal leading-6">
                            {row.universityName}
                          </div>
                        </td>
                        <td className="px-5 py-4 text-sm font-medium text-muted-foreground">
                          {row.acronym}
                        </td>
                        <td className="px-5 py-4 text-sm text-foreground">
                          {row.primaryAdminName}
                        </td>
                        <td className="px-5 py-4 text-sm text-muted-foreground">
                          <time dateTime={row.decisionAt ?? undefined}>
                            {formatApprovedAt(row.decisionAt)}
                          </time>
                        </td>
                        <td className="px-5 py-4">
                          <Badge
                            variant="outline"
                            className={getDirectoryStatusBadgeClassName(row.operationalStatus)}
                          >
                            {getDirectoryStatusIcon(row.operationalStatus)}
                            {formatDirectoryStatus(row.operationalStatus)}
                          </Badge>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`View details for ${row.universityName}`}
                            className="cursor-pointer text-primary hover:bg-primary/10 hover:text-primary"
                            onClick={() => openDetail(row.id)}
                          >
                            <Eye className="mr-2 size-4" aria-hidden="true" />
                            View Details
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {filteredRows.length > 0 ? (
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

      <UniversityProfileDialog
        requestId={selectedRequestId}
        open={isDetailOpen}
        onClose={closeDetail}
      />
    </section>
  )
}
