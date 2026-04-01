import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, Search } from 'lucide-react'

import { listRegistrationRequests } from '@/api/admin/registration'
import { TablePagination } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import RequestDetailModal from '@/features/super-admin/registration/request-detail-modal'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useIsMobile } from '@/hooks/use-mobile'

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]

function formatApprovedAt(value: string | null): string {
  if (!value) return '—'
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(value))
  } catch {
    return '—'
  }
}

export default function UniversityDirectoryPage(): JSX.Element {
  const [searchInput, setSearchInput] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const isMobile = useIsMobile()
  const queryClient = useQueryClient()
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

  const items = useMemo(() => data?.items ?? [], [data])
  const totalItems = data?.total ?? 0
  const resolvedPageSize = data?.pageSize ?? pageSize
  const totalPages = totalItems === 0 ? 0 : Math.max(1, Math.ceil(totalItems / resolvedPageSize))
  const safePage = totalPages > 0 ? Math.min(Math.max(1, page), totalPages) : 1
  const showInitialLoading = isLoading && !data
  const showUpdating = useDelayedFlag(isFetching && Boolean(data), 250)

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch])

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

  return (
    <section aria-label="University directory" className="space-y-6">
      <header className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          University Directory
        </h2>
        <p className="text-sm text-muted-foreground">
          View approved university partners and open the original registration record when you need
          the full submission history.
        </p>
      </header>

      <div className="rounded-xl border border-border bg-background p-3.5 shadow-sm">
        <label htmlFor="super-admin-university-directory-search" className="sr-only">
          Search universities
        </label>
        <div className="relative max-w-xl">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="super-admin-university-directory-search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by university name or acronym"
            className="pl-10"
          />
        </div>
      </div>

      {showInitialLoading ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4">
          <div className="space-y-3" aria-hidden="true">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={`university-directory-skeleton-row-${index}`}
                className="grid grid-cols-12 items-center gap-3"
              >
                <Skeleton className="col-span-5 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-1 h-4" />
              </div>
            ))}
          </div>
          <span className="sr-only">Loading university directory</span>
        </div>
      ) : isError ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-6 text-sm text-destructive">
          We couldn&apos;t load the university directory right now. Please try again.
        </div>
      ) : totalItems === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-8 text-center">
          <h3 className="text-base font-medium text-foreground">
            {debouncedSearch.length > 0
              ? 'No partnered universities match that search.'
              : 'No partnered universities are available yet.'}
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            {debouncedSearch.length > 0
              ? 'Try a different university name or acronym.'
              : 'Approved universities will appear here after their registration is completed.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {isMobile ? (
            <div className="space-y-3" data-testid="university-directory-mobile-list">
              {items.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl border border-border bg-background p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-foreground">
                        {item.universityName}
                      </h3>
                      <p className="text-sm text-muted-foreground">{item.acronym}</p>
                    </div>
                    <span className="rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                      Partnered
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">
                    Approved on {formatApprovedAt(item.decisionAt)}
                  </p>
                  <Button
                    className="mt-4 w-full cursor-pointer"
                    size="sm"
                    variant="outline"
                    onClick={() => openDetail(item.id)}
                  >
                    View registration
                  </Button>
                </article>
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <table
                className="min-w-full divide-y divide-border"
                aria-label="University directory"
              >
                <thead className="bg-muted/40">
                  <tr>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                    >
                      University
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                    >
                      Acronym
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                    >
                      Approved on
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground"
                    >
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-background">
                  {items.map((item) => (
                    <tr key={item.id} className="transition-colors duration-150 hover:bg-muted/40">
                      <td className="px-4 py-3 text-sm font-medium text-foreground">
                        {item.universityName}
                      </td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">{item.acronym}</td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">
                        <span className="rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                          Partnered
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">
                        <time dateTime={item.decisionAt ?? undefined}>
                          {formatApprovedAt(item.decisionAt)}
                        </time>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`View registration for ${item.universityName}`}
                          className="cursor-pointer"
                          onClick={() => openDetail(item.id)}
                        >
                          <Eye className="size-4" />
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
              isUpdating={showUpdating}
            />
          </div>
        </div>
      )}

      <RequestDetailModal
        requestId={selectedRequestId}
        open={isDetailOpen}
        onClose={closeDetail}
        onActionComplete={() => {
          Promise.all([
            queryClient.invalidateQueries({
              queryKey: ['super-admin', 'university-directory'],
              exact: false,
            }),
            queryClient.invalidateQueries({ queryKey: ['registrationRequests'], exact: false }),
          ]).catch(() => {})
        }}
      />
    </section>
  )
}
