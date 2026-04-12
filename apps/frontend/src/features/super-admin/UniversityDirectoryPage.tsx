import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  CirclePause,
  Download,
  Eye,
  Search,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  bulkDeactivateUniversities,
  listUniversityDirectory,
  type UniversityDirectoryListItem,
  type UniversityDirectoryStatus,
} from '@/api/admin/universities'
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
import SuperAdminMetricCard, {
  type SuperAdminMetricCardDefinition,
} from '@/features/super-admin/SuperAdminMetricCard'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import UniversityProfileDialog from '@/features/super-admin/UniversityProfileDialog'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useIsMobile } from '@/hooks/use-mobile'
import { parseApiError } from '@/lib/api-error'

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const STATUS_FILTER_OPTIONS: Array<{ value: 'all' | UniversityDirectoryStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
]
const EMPTY_UNIVERSITY_ROWS: UniversityDirectoryListItem[] = []

function formatDate(value: string | null): string {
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

function formatStatus(status: UniversityDirectoryStatus): string {
  return status === 'active' ? 'Active' : 'Inactive'
}

function getStatusBadgeClassName(status: UniversityDirectoryStatus): string {
  return status === 'active'
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
    : 'border-amber-200 bg-amber-50 text-amber-700'
}

function getStatusIcon(status: UniversityDirectoryStatus): JSX.Element {
  return status === 'active' ? (
    <CheckCircle2 className="size-3.5" aria-hidden="true" />
  ) : (
    <CirclePause className="size-3.5" aria-hidden="true" />
  )
}

function getUniversityAcronymLabel(value: string | null): string {
  return value?.trim() || 'Not available'
}

function getPrimaryAdminLabel(row: UniversityDirectoryListItem): string {
  return row.primaryAdmin.fullName || row.primaryAdmin.email || 'Not available'
}

function escapeCsv(value: string): string {
  if (value.includes('"') || value.includes(',') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function universityCsv(rows: UniversityDirectoryListItem[]): string {
  const header = [
    'University Name',
    'Acronym',
    'Date Onboarded',
    'Status',
    'Primary Admin',
    'Primary Admin Email',
  ]
  const body = rows.map((row) => [
    row.name,
    getUniversityAcronymLabel(row.acronym),
    formatDate(row.onboardedAt),
    formatStatus(row.status),
    getPrimaryAdminLabel(row),
    row.primaryAdmin.email ?? '',
  ])
  return [header, ...body].map((line) => line.map(escapeCsv).join(',')).join('\n')
}

async function countRecentlyAddedUniversities(): Promise<number> {
  const pageSize = 100
  const firstPage = await listUniversityDirectory({ status: 'all', page: 1, pageSize })
  let recentlyAddedCount = firstPage.items.filter((item) => Boolean(item.onboardedAt)).length
  const totalPages = Math.ceil(firstPage.total / pageSize)

  if (totalPages <= 1) {
    return recentlyAddedCount
  }

  const remainingPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) =>
      listUniversityDirectory({
        status: 'all',
        page: index + 2,
        pageSize,
      }),
    ),
  )

  for (const response of remainingPages) {
    recentlyAddedCount += response.items.filter((item) => Boolean(item.onboardedAt)).length
  }

  return recentlyAddedCount
}

export default function UniversityDirectoryPage(): JSX.Element {
  const queryClient = useQueryClient()
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | UniversityDirectoryStatus>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [selectedUniversityIds, setSelectedUniversityIds] = useState<number[]>([])
  const [selectedUniversityId, setSelectedUniversityId] = useState<number | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const isMobile = useIsMobile()
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 250)

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ['super-admin', 'universities', debouncedSearch, statusFilter, page, pageSize],
    queryFn: () =>
      listUniversityDirectory({
        search: debouncedSearch || undefined,
        status: statusFilter,
        page,
        pageSize,
      }),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
  const recentlyAddedMetricQuery = useQuery({
    queryKey: ['super-admin', 'university-directory', 'metric', 'recently_added'],
    queryFn: countRecentlyAddedUniversities,
    staleTime: 30_000,
  })

  const rows = data?.items ?? EMPTY_UNIVERSITY_ROWS
  const totalItems = data?.total ?? 0
  const resolvedPageSize = data?.pageSize ?? pageSize
  const totalPages = totalItems === 0 ? 0 : Math.max(1, Math.ceil(totalItems / resolvedPageSize))
  const safePage = totalPages > 0 ? Math.min(Math.max(1, page), totalPages) : 1
  const showInitialLoading = isLoading && !data
  const showUpdating = useDelayedFlag(isFetching && Boolean(data), 250)
  const hasSelection = selectedUniversityIds.length > 0
  const selectedRows = rows.filter((row) => selectedUniversityIds.includes(row.id))
  const selectedActiveCount = selectedRows.filter((row) => row.status === 'active').length
  const selectedInactiveCount = selectedRows.length - selectedActiveCount
  const allVisibleSelected =
    rows.length > 0 && rows.every((row) => selectedUniversityIds.includes(row.id))
  const someVisibleSelected =
    !allVisibleSelected && rows.some((row) => selectedUniversityIds.includes(row.id))

  const bulkArchiveMutation = useMutation({
    mutationFn: async (universityIds: number[]) => bulkDeactivateUniversities(universityIds),
    onSuccess: async (result) => {
      const archivedCount = result.updated.length
      const skippedCount = result.skipped.length
      if (archivedCount > 0) {
        toast.success(`Archived ${archivedCount} universit${archivedCount === 1 ? 'y' : 'ies'}.`)
      } else if (skippedCount > 0) {
        toast.error('Selected universities are already inactive.')
      }
      setSelectedUniversityIds([])
      await queryClient.invalidateQueries({ queryKey: ['super-admin', 'universities'] })
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to archive selected universities.')
    },
  })

  const metricCards = useMemo<SuperAdminMetricCardDefinition[]>(
    () => [
      {
        title: 'Total Universities',
        value: data?.summary.total ?? 0,
        icon: Building2,
        accentClassName: 'bg-primary',
        iconContainerClassName: 'bg-primary/12',
        iconClassName: 'text-primary',
      },
      {
        title: 'Active Universities',
        value: data?.summary.active ?? 0,
        icon: CheckCircle2,
        accentClassName: 'bg-emerald-500',
        iconContainerClassName: 'bg-emerald-500/12',
        iconClassName: 'text-emerald-600',
      },
      {
        title: 'Inactive Universities',
        value: data?.summary.inactive ?? 0,
        icon: CirclePause,
        accentClassName: 'bg-amber-500',
        iconContainerClassName: 'bg-amber-500/14',
        iconClassName: 'text-amber-600',
      },
      {
        title: 'Recently Added',
        value: recentlyAddedMetricQuery.data ?? 0,
        icon: ArrowUpRight,
        accentClassName: 'bg-yellow-500',
        iconContainerClassName: 'bg-yellow-500/14',
        iconClassName: 'text-yellow-600',
      },
    ],
    [
      data?.summary.active,
      data?.summary.inactive,
      data?.summary.total,
      recentlyAddedMetricQuery.data,
    ],
  )

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, statusFilter])

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage)
    }
  }, [page, safePage])

  useEffect(() => {
    const visibleIds = new Set(rows.map((row) => row.id))
    setSelectedUniversityIds((current) => {
      const next = current.filter((id) => visibleIds.has(id))
      return next.length === current.length ? current : next
    })
  }, [rows])

  const openDetail = (universityId: number) => {
    setSelectedUniversityId(universityId)
    setIsDetailOpen(true)
  }

  const closeDetail = () => {
    setSelectedUniversityId(null)
    setIsDetailOpen(false)
  }

  const clearFilters = () => {
    setSearchInput('')
    setStatusFilter('all')
  }

  const toggleSelectOne = (universityId: number, checked: boolean) => {
    setSelectedUniversityIds((current) => {
      if (checked) {
        if (current.includes(universityId)) {
          return current
        }
        return [...current, universityId]
      }
      return current.filter((id) => id !== universityId)
    })
  }

  const toggleSelectAllVisible = (checked: boolean) => {
    const visibleIds = rows.map((row) => row.id)
    setSelectedUniversityIds((current) => {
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
    const csv = universityCsv(selectedRows)
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `university-directory-${new Date().toISOString().slice(0, 10)}.csv`,
    )
  }

  return (
    <section aria-label="University directory" className="space-y-6 lg:space-y-7">
      <PageSectionIntro
        eyebrow="University Management"
        title="University Directory"
        description="Manage university activation and university admin accounts without entering tenant data."
        contentClassName="space-y-2"
      />

      {showInitialLoading ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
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
                  <Skeleton className="col-span-3 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-1 h-4" />
                </div>
              ))}
            </div>
            <span className="sr-only">Loading university directory</span>
          </div>
        </>
      ) : isError ? (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 shadow-sm">
          <PageTableStateCard pageSize={pageSize} className="text-center text-sm text-destructive">
            We couldn&apos;t load the university directory right now. Please try again.
          </PageTableStateCard>
        </div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {metricCards.map((card) => (
              <SuperAdminMetricCard key={card.title} definition={card} />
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
                    setStatusFilter(value as 'all' | UniversityDirectoryStatus)
                  }
                >
                  <SelectTrigger
                    id="super-admin-university-directory-status-filter"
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
                  Selected {selectedUniversityIds.length} universit
                  {selectedUniversityIds.length === 1 ? 'y' : 'ies'}
                </p>
                <p className="text-sm leading-5 text-muted-foreground">
                  {selectedActiveCount} active (archive), {selectedInactiveCount} already inactive.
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
                  disabled={bulkArchiveMutation.isPending || selectedActiveCount === 0}
                  onClick={() => bulkArchiveMutation.mutate(selectedUniversityIds)}
                >
                  {bulkArchiveMutation.isPending ? 'Archiving…' : 'Bulk archive'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedUniversityIds([])}
                >
                  Clear selection
                </Button>
              </div>
            </div>
          ) : null}

          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            {rows.length === 0 ? (
              <PageTableStateCard pageSize={resolvedPageSize}>
                <OperationalDataEmptyState
                  title="No universities match current filters"
                  description="Clear search or filters to review more universities."
                  icon={<Download className="size-5" aria-hidden="true" />}
                  actionLabel="Clear filters"
                  actionVariant="outline"
                  onAction={clearFilters}
                />
              </PageTableStateCard>
            ) : isMobile ? (
              <div className="space-y-3 p-4" data-testid="university-directory-mobile-list">
                {rows.map((row) => (
                  <article
                    key={row.id}
                    className="rounded-2xl border border-border bg-background p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() => openDetail(row.id)}
                          className="cursor-pointer text-left text-base font-semibold text-foreground hover:text-primary"
                        >
                          {row.name}
                        </button>
                        <p className="text-sm text-muted-foreground">
                          {getUniversityAcronymLabel(row.acronym)}
                        </p>
                        <p className="text-sm text-muted-foreground">{getPrimaryAdminLabel(row)}</p>
                      </div>
                      <Badge variant="outline" className={getStatusBadgeClassName(row.status)}>
                        {getStatusIcon(row.status)}
                        {formatStatus(row.status)}
                      </Badge>
                    </div>
                    <p className="mt-3 text-sm text-muted-foreground">
                      Onboarded {formatDate(row.onboardedAt)}
                    </p>
                    {row.primaryAdmin.email ? (
                      <p className="mt-1 text-sm text-muted-foreground">{row.primaryAdmin.email}</p>
                    ) : null}
                    <Button
                      type="button"
                      className="mt-4 w-full cursor-pointer"
                      size="sm"
                      variant="outline"
                      onClick={() => openDetail(row.id)}
                    >
                      <Eye className="mr-2 size-4" aria-hidden="true" />
                      View details
                    </Button>
                  </article>
                ))}
              </div>
            ) : (
              <Table className="table-fixed" aria-label="University directory">
                <TableHeader className="bg-primary/5">
                  <TableRow>
                    <TableHead className="w-[5%] px-4 py-3 text-center">
                      <Checkbox
                        aria-label="Select all visible universities"
                        checked={allVisibleSelected}
                        ref={(input) => {
                          if (input) {
                            input.indeterminate = someVisibleSelected
                          }
                        }}
                        onChange={(event) => toggleSelectAllVisible(event.target.checked)}
                      />
                    </TableHead>
                    <TableHead className="w-[30%] px-4 py-3">University Name</TableHead>
                    <TableHead className="w-[11%] px-4 py-3">Acronym</TableHead>
                    <TableHead className="w-[14%] px-4 py-3">Date Onboarded</TableHead>
                    <TableHead className="w-[12%] px-4 py-3">Status</TableHead>
                    <TableHead className="w-[18%] px-4 py-3">Primary Admin</TableHead>
                    <TableHead className="w-[10%] px-4 py-3 text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow
                      key={row.id}
                      data-state={selectedUniversityIds.includes(row.id) ? 'selected' : undefined}
                    >
                      <TableCell className="px-4 py-4 text-center">
                        <Checkbox
                          aria-label={`Select ${row.name}`}
                          checked={selectedUniversityIds.includes(row.id)}
                          onChange={(event) => toggleSelectOne(row.id, event.target.checked)}
                        />
                      </TableCell>
                      <TableCell className="px-4 py-4 text-sm text-foreground">
                        <button
                          type="button"
                          onClick={() => openDetail(row.id)}
                          className="cursor-pointer text-left font-semibold hover:text-primary"
                        >
                          {row.name}
                        </button>
                      </TableCell>
                      <TableCell className="px-4 py-4 text-sm text-muted-foreground">
                        {getUniversityAcronymLabel(row.acronym)}
                      </TableCell>
                      <TableCell className="px-4 py-4 text-sm text-muted-foreground">
                        <time dateTime={row.onboardedAt ?? undefined}>
                          {formatDate(row.onboardedAt)}
                        </time>
                      </TableCell>
                      <TableCell className="px-4 py-4">
                        <Badge variant="outline" className={getStatusBadgeClassName(row.status)}>
                          {getStatusIcon(row.status)}
                          {formatStatus(row.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="px-4 py-4 text-sm text-foreground">
                        <div className="space-y-1">
                          <p className="font-medium">{getPrimaryAdminLabel(row)}</p>
                          {row.primaryAdmin.email ? (
                            <p className="text-muted-foreground">{row.primaryAdmin.email}</p>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-4 text-right">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`View details for ${row.name}`}
                          className="size-8 cursor-pointer text-primary hover:bg-primary/10 hover:text-primary"
                          onClick={() => openDetail(row.id)}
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
                />
              </div>
            ) : null}
          </div>
        </>
      )}

      <UniversityProfileDialog
        universityId={selectedUniversityId}
        open={isDetailOpen}
        onClose={closeDetail}
      />
    </section>
  )
}
