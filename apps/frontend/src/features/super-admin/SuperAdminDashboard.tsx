import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { Activity, Building2, Eye, FileClock, Users } from 'lucide-react'

import {
  getSuperAdminDashboardSummary,
  getSuperAdminUniversityGrowth,
  type RecentActivityItem,
} from '@/api/admin/dashboard'
import { listUniversityDirectory } from '@/api/admin/universities'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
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
import SuperAdminRecentActivityDetailModal from '@/features/super-admin/SuperAdminRecentActivityDetailModal'
import SuperAdminUniversityGrowthChart from '@/features/super-admin/SuperAdminUniversityGrowthChart'

const DASHBOARD_POLL_INTERVAL = 15_000
const GROWTH_POLL_INTERVAL = 5_000
const ACTIVITY_PAGE_SIZE_OPTIONS = [5, 10, 20]
const GROWTH_WINDOW_OPTIONS = [
  { value: 6, label: 'Last 6 Months' },
  { value: 12, label: 'Last 12 Months' },
] as const

type MetricCardDefinition = SuperAdminMetricCardDefinition
type GrowthWindowMonths = (typeof GROWTH_WINDOW_OPTIONS)[number]['value']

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

function formatTimestamp(value: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return '—'
  }
}

function formatRelativeTime(value: string): string {
  try {
    const timestamp = new Date(value).getTime()
    const elapsed = timestamp - Date.now()
    const absMinutes = Math.abs(elapsed) / 60_000
    const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

    if (absMinutes < 60) {
      return formatter.format(Math.round(elapsed / 60_000), 'minute')
    }

    const absHours = absMinutes / 60
    if (absHours < 24) {
      return formatter.format(Math.round(elapsed / 3_600_000), 'hour')
    }

    const absDays = absHours / 24
    if (absDays < 7) {
      return formatter.format(Math.round(elapsed / 86_400_000), 'day')
    }

    return formatTimestamp(value)
  } catch {
    return formatTimestamp(value)
  }
}

function formatActivityMeta(item: RecentActivityItem): string {
  const parts = [item.actorName]
  if (item.universityAcronym) {
    parts.push(item.universityAcronym)
  }
  return parts.join(' • ')
}

function ActivityListSkeleton(): JSX.Element {
  return (
    <div className="space-y-3 px-5 py-5 sm:px-6">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="space-y-2 rounded-lg border border-border/70 px-4 py-4">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
    </div>
  )
}

function ActivityEmptyState(): JSX.Element {
  return (
    <div className="px-5 py-8 text-sm text-muted-foreground sm:px-6">
      No recent platform activity yet.
    </div>
  )
}

export default function SuperAdminDashboard(): JSX.Element {
  const [activityPage, setActivityPage] = useState(1)
  const [activityPageSize, setActivityPageSize] = useState(5)
  const [growthWindowMonths, setGrowthWindowMonths] = useState<GrowthWindowMonths>(6)
  const [isActivityDetailOpen, setIsActivityDetailOpen] = useState(false)
  const [selectedActivity, setSelectedActivity] = useState<RecentActivityItem | null>(null)
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const search = useRouterState({ select: (state) => state.location.search })
  const currentSearch = useMemo(() => searchToObject(search), [search])

  const dashboardQuery = useQuery({
    queryKey: ['super-admin', 'dashboard', 'summary'],
    queryFn: getSuperAdminDashboardSummary,
    staleTime: DASHBOARD_POLL_INTERVAL / 2,
    refetchInterval: DASHBOARD_POLL_INTERVAL,
  })
  const directorySummaryQuery = useQuery({
    queryKey: ['super-admin', 'dashboard', 'active-universities-summary'],
    queryFn: () => listUniversityDirectory({ status: 'all', page: 1, pageSize: 1 }),
    staleTime: DASHBOARD_POLL_INTERVAL / 2,
    refetchInterval: DASHBOARD_POLL_INTERVAL,
  })
  const universityGrowthQuery = useQuery({
    queryKey: ['super-admin', 'dashboard', 'university-growth', growthWindowMonths],
    queryFn: () => getSuperAdminUniversityGrowth(growthWindowMonths),
    staleTime: GROWTH_POLL_INTERVAL / 2,
    refetchInterval: GROWTH_POLL_INTERVAL,
    refetchIntervalInBackground: true,
  })

  const openRegistrationQueue = () => {
    navigate({
      to: pathname,
      search: { ...currentSearch, view: 'university_registration_requests' },
    }).catch(() => {})
  }
  const openActivityDetail = (item: RecentActivityItem) => {
    setSelectedActivity(item)
    setIsActivityDetailOpen(true)
  }
  const closeActivityDetail = () => {
    setIsActivityDetailOpen(false)
    setSelectedActivity(null)
  }

  const totals = dashboardQuery.data?.totals
  const recentActivity = dashboardQuery.data?.recentActivity ?? []
  const universityGrowthPoints = universityGrowthQuery.data?.points ?? []
  const hasGrowthData = universityGrowthPoints.length > 0
  const showGrowthLoading = universityGrowthQuery.isLoading && !hasGrowthData
  const showGrowthHardError = universityGrowthQuery.isError && !hasGrowthData
  const showGrowthStaleWarning = universityGrowthQuery.isError && hasGrowthData
  const activityTotalItems = recentActivity.length
  const activityTotalPages =
    activityTotalItems === 0 ? 0 : Math.max(1, Math.ceil(activityTotalItems / activityPageSize))
  const safeActivityPage =
    activityTotalPages > 0 ? Math.min(Math.max(activityPage, 1), activityTotalPages) : 1
  const activityPageStart = (safeActivityPage - 1) * activityPageSize
  const pagedActivities = recentActivity.slice(
    activityPageStart,
    activityPageStart + activityPageSize,
  )
  useEffect(() => {
    if (activityPage !== safeActivityPage) {
      setActivityPage(safeActivityPage)
    }
  }, [activityPage, safeActivityPage])

  const metricCards: MetricCardDefinition[] = [
    {
      title: 'Total Universities',
      value: totals?.totalUniversities ?? 0,
      icon: Building2,
      accentClassName: 'bg-primary',
      iconContainerClassName: 'bg-primary/12',
      iconClassName: 'text-primary',
    },
    {
      title: 'Active Universities',
      value: directorySummaryQuery.data?.summary.active ?? 0,
      icon: Building2,
      accentClassName: 'bg-emerald-500',
      iconContainerClassName: 'bg-emerald-500/12',
      iconClassName: 'text-emerald-600',
    },
    {
      title: 'Pending Registrations',
      value: totals?.pendingRegistrations ?? 0,
      icon: FileClock,
      accentClassName: 'bg-amber-500',
      iconContainerClassName: 'bg-amber-500/14',
      iconClassName: 'text-amber-600',
      interactive: true,
      onClick: openRegistrationQueue,
      ariaLabel: 'Open pending registrations review page',
    },
    {
      title: 'Total Users',
      value: totals?.totalUsers ?? 0,
      icon: Users,
      accentClassName: 'bg-yellow-500',
      iconContainerClassName: 'bg-yellow-500/14',
      iconClassName: 'text-yellow-600',
    },
  ]

  return (
    <section aria-label="Platform dashboard" className="space-y-6 lg:space-y-7">
      <PageSectionIntro
        title="Dashboard"
        description="High-level platform summary for active universities, users, registrations, and recent platform activity."
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {metricCards.map((card) => (
          <SuperAdminMetricCard key={card.title} definition={card} />
        ))}
      </div>

      <Card className="gap-0 border-border/80 py-0 shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border/70 px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
          <div className="space-y-1">
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              University Growth
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">
              New institutional registrations over the selected month window.
            </p>
          </div>
          <Select
            value={String(growthWindowMonths)}
            onValueChange={(next) => {
              const parsed = Number(next)
              if (parsed === 6 || parsed === 12) {
                setGrowthWindowMonths(parsed)
              }
            }}
          >
            <SelectTrigger
              className="w-full sm:w-[11rem]"
              aria-label="University growth time window"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {GROWTH_WINDOW_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={String(option.value)}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="px-5 py-5 sm:px-6">
          {showGrowthLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-8 w-full" />
              ))}
            </div>
          ) : null}

          {hasGrowthData ? (
            <SuperAdminUniversityGrowthChart points={universityGrowthPoints} />
          ) : null}

          {!showGrowthLoading && !universityGrowthQuery.isError && !hasGrowthData ? (
            <p className="text-sm text-muted-foreground">
              No university registration data for the selected window.
            </p>
          ) : null}

          {showGrowthHardError ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                We couldn&apos;t load university growth analytics right now.
              </p>
              <Button
                type="button"
                variant="outline"
                className="cursor-pointer"
                onClick={() => {
                  universityGrowthQuery.refetch().catch(() => {})
                }}
              >
                Retry
              </Button>
            </div>
          ) : null}

          {showGrowthStaleWarning ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Live refresh is temporarily unavailable. Showing last updated data.
            </p>
          ) : null}
        </div>
      </Card>

      <Card className="gap-0 border-border/80 py-0 shadow-sm">
        <div className="flex items-center justify-between border-b border-border/70 px-5 py-5 sm:px-6">
          <div className="space-y-1">
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              Recent Activity
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">
              Latest 20 platform-management events.
            </p>
          </div>
          <span className="inline-flex size-10 items-center justify-center rounded-lg border border-border/80 bg-muted/30 text-muted-foreground">
            <Activity className="size-4" aria-hidden="true" />
          </span>
        </div>

        {dashboardQuery.isLoading ? <ActivityListSkeleton /> : null}

        {dashboardQuery.isError ? (
          <div className="space-y-4 px-5 py-8 sm:px-6">
            <p className="text-sm text-muted-foreground">
              We couldn&apos;t load the platform dashboard right now.
            </p>
            <Button
              type="button"
              variant="outline"
              className="cursor-pointer"
              onClick={() => {
                dashboardQuery.refetch().catch(() => {})
              }}
            >
              Retry
            </Button>
          </div>
        ) : null}

        {!dashboardQuery.isLoading && !dashboardQuery.isError && activityTotalItems === 0 ? (
          <ActivityEmptyState />
        ) : null}

        {!dashboardQuery.isLoading && !dashboardQuery.isError && activityTotalItems > 0 ? (
          <div className="divide-y divide-border/70">
            {pagedActivities.map((item) => (
              <div key={item.id} className="flex w-full flex-col gap-2 px-5 py-4 sm:px-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    <p className="text-sm text-muted-foreground">{formatActivityMeta(item)}</p>
                  </div>
                  <div className="flex items-start gap-2">
                    <time
                      className="shrink-0 pt-1 text-xs font-medium text-muted-foreground"
                      dateTime={item.occurredAt}
                    >
                      {formatRelativeTime(item.occurredAt)}
                    </time>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`View details for ${item.title}`}
                      className="size-8 cursor-pointer text-primary hover:bg-primary/10 hover:text-primary"
                      onClick={() => openActivityDetail(item)}
                    >
                      <Eye className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {!dashboardQuery.isLoading &&
        !dashboardQuery.isError &&
        shouldRenderTablePagination({
          page: safeActivityPage,
          pageSize: activityPageSize,
          totalItems: activityTotalItems,
          totalPages: activityTotalPages,
        }) ? (
          <div className="border-t border-border bg-background px-5 py-4 sm:px-6">
            <TablePagination
              pagination={{
                page: safeActivityPage,
                pageSize: activityPageSize,
                totalItems: activityTotalItems,
                totalPages: activityTotalPages,
              }}
              onPageChange={setActivityPage}
              onPageSizeChange={(nextPageSize) => {
                setActivityPageSize(nextPageSize)
                setActivityPage(1)
              }}
              pageSizeOptions={ACTIVITY_PAGE_SIZE_OPTIONS}
              isUpdating={dashboardQuery.isFetching && Boolean(dashboardQuery.data)}
            />
          </div>
        ) : null}
      </Card>

      <SuperAdminRecentActivityDetailModal
        open={isActivityDetailOpen}
        item={selectedActivity}
        onClose={closeActivityDetail}
      />
    </section>
  )
}
