import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { TablePagination } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useIsMobile } from '@/hooks/use-mobile'
import {
  listRegistrationRequests,
  type RegistrationListItem,
  type RegistrationStatus,
  type ListRegistrationRequestsParams,
} from '@/api/admin/registration'
import RequestDetailModal from '@/features/super-admin/registration/request-detail-modal'

type StatusFilter = RegistrationStatus | 'all' | 'completed'

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'submitted', label: 'Pending' },
  { value: 'in_review', label: 'In review' },
  { value: 'completed', label: 'Completed' },
  { value: 'all', label: 'All' },
]
const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]

function mapCompletedStatus(item: RegistrationListItem): RegistrationStatus {
  if (item.status === 'approved' || item.status === 'rejected') {
    return item.status
  }
  return item.status
}

function getStatusLabel(status: RegistrationStatus): string {
  switch (status) {
    case 'submitted':
      return 'Pending'
    case 'in_review':
      return 'In review'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
    default:
      return status
  }
}

export default function RequestsWorkbench(): JSX.Element {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('submitted')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const isMobile = useIsMobile()
  const queryClient = useQueryClient()

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['registrationRequests', statusFilter, page, pageSize],
    queryFn: () => {
      const params: ListRegistrationRequestsParams = {}
      if (statusFilter !== 'all') {
        params.status = statusFilter
      }
      params.page = page
      params.pageSize = pageSize
      return listRegistrationRequests(params)
    },
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })

  const items = useMemo(() => {
    return data?.items ?? []
  }, [data])
  const totalItems = data?.total ?? 0
  const resolvedPageSize = data?.pageSize ?? pageSize
  const totalPages = totalItems === 0 ? 0 : Math.max(1, Math.ceil(totalItems / resolvedPageSize))
  const safePage = totalPages > 0 ? Math.min(Math.max(1, page), totalPages) : 1
  const showInitialListLoading = isLoading && !data
  const showListUpdating = useDelayedFlag(isFetching && Boolean(data), 250)

  useEffect(() => {
    setPage(1)
  }, [statusFilter])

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
    setIsDetailOpen(false)
    setSelectedRequestId(null)
  }

  return (
    <section aria-label="Super Admin registration requests" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Registration requests
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Claim, review, and decide on new university registrations.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((filter) => (
            <Button
              key={filter.value}
              variant={filter.value === statusFilter ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStatusFilter(filter.value)}
            >
              {filter.label}
            </Button>
          ))}
        </div>
      </header>

      {showInitialListLoading ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4">
          <div className="space-y-3" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={`registration-request-skeleton-row-${index}`}
                className="grid grid-cols-12 items-center gap-3"
              >
                <Skeleton className="col-span-4 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
              </div>
            ))}
          </div>
          <span className="sr-only">Loading registration requests</span>
        </div>
      ) : totalItems === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-8 text-center">
          <h3 className="text-base font-medium text-foreground">
            All caught up! No registration requests to review right now.
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            New universities will appear here as soon as they submit their details.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {isMobile ? (
            <div className="space-y-3" data-testid="registration-requests-mobile-list">
              {items.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-border bg-background p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-foreground">
                        {item.universityName}
                      </h3>
                      <p className="text-sm text-muted-foreground">{item.acronym}</p>
                    </div>
                    <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {getStatusLabel(mapCompletedStatus(item))}
                    </span>
                  </div>
                  <div className="mt-3 text-sm text-muted-foreground">
                    {item.claimedBy ? `Claimed by ${item.claimedBy.fullName}` : 'Unclaimed'}
                  </div>
                  <Button className="mt-4 w-full" size="sm" onClick={() => openDetail(item.id)}>
                    View details
                  </Button>
                </article>
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <table
                className="min-w-full divide-y divide-border"
                aria-label="Registration requests"
              >
                <thead className="bg-muted/40">
                  <tr>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground"
                    >
                      University
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground"
                    >
                      Acronym
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground"
                    >
                      Claimed by
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-right text-xs font-semibold uppercase text-muted-foreground"
                    >
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-background">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/40">
                      <td className="px-4 py-3 text-sm font-medium text-foreground">
                        {item.universityName}
                      </td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">{item.acronym}</td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">
                        {getStatusLabel(mapCompletedStatus(item))}
                      </td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">
                        {item.claimedBy ? item.claimedBy.fullName : 'Unclaimed'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => openDetail(item.id)}>
                          View details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="rounded-xl border border-border bg-background px-4 py-3">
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
              isUpdating={showListUpdating}
            />
          </div>
        </div>
      )}

      <RequestDetailModal
        requestId={selectedRequestId}
        open={isDetailOpen}
        onClose={closeDetail}
        onActionComplete={() =>
          queryClient
            .invalidateQueries({ queryKey: ['registrationRequests'], exact: false })
            .catch(() => {})
        }
      />
    </section>
  )
}
