import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useIsMobile } from '@/hooks/use-mobile'
import {
  listRegistrationRequests,
  type RegistrationListItem,
  type RegistrationStatus,
} from '@/api/admin/registration'
import RequestDetailModal from '@/features/super-admin/registration/request-detail-modal'

type StatusFilter = RegistrationStatus | 'all'

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'submitted', label: 'Pending' },
  { value: 'in_review', label: 'In review' },
  { value: 'completed', label: 'Completed' },
  { value: 'all', label: 'All' },
]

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
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const isMobile = useIsMobile()
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['registrationRequests', statusFilter],
    queryFn: () => {
      const params =
        statusFilter === 'all' ? {} : statusFilter === 'completed' ? {} : { status: statusFilter }
      return listRegistrationRequests(params)
    },
    staleTime: 30_000,
  })

  const items = useMemo(() => {
    if (!data) return []
    if (statusFilter !== 'completed') return data
    return data.filter((item) => ['approved', 'rejected'].includes(item.status))
  }, [data, statusFilter])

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

      {isLoading ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Loading registration requests...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-8 text-center">
          <h3 className="text-base font-medium text-foreground">
            All caught up! No registration requests to review right now.
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            New universities will appear here as soon as they submit their details.
          </p>
        </div>
      ) : isMobile ? (
        <div className="space-y-3" data-testid="registration-requests-mobile-list">
          {items.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl border border-border bg-background p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-foreground">{item.universityName}</h3>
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
          <table className="min-w-full divide-y divide-border" aria-label="Registration requests">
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
