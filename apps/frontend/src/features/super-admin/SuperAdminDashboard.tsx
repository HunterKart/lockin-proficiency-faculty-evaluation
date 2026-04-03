import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { Activity, ArrowRight, Building2, FileClock, ShieldCheck, Users } from 'lucide-react'

import { getSuperAdminDashboardSummary, type RecentActivityItem } from '@/api/admin/dashboard'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import SuperAdminMetricCard, {
  type SuperAdminMetricCardDefinition,
} from '@/features/super-admin/SuperAdminMetricCard'

const DASHBOARD_POLL_INTERVAL = 15_000

type MetricCardDefinition = SuperAdminMetricCardDefinition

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

  const openRegistrationQueue = () => {
    navigate({
      to: pathname,
      search: { ...currentSearch, view: 'university_registration_requests' },
    }).catch(() => {})
  }

  const totals = dashboardQuery.data?.totals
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
      title: 'Pending Registrations',
      value: totals?.pendingRegistrations ?? 0,
      icon: FileClock,
      accentClassName: 'bg-amber-500',
      iconContainerClassName: 'bg-amber-500/14',
      iconClassName: 'text-amber-600',
      interactive: true,
      onClick: openRegistrationQueue,
      ariaLabel: 'Open pending registrations review page',
      context: 'Open review queue',
    },
    {
      title: 'Total Users',
      value: totals?.totalUsers ?? 0,
      icon: Users,
      accentClassName: 'bg-emerald-500',
      iconContainerClassName: 'bg-emerald-500/12',
      iconClassName: 'text-emerald-600',
    },
    {
      title: 'Platform Admins',
      value: totals?.platformAdmins ?? 0,
      icon: ShieldCheck,
      accentClassName: 'bg-slate-700',
      iconContainerClassName: 'bg-slate-700/10',
      iconClassName: 'text-slate-700',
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
        <div className="flex items-center justify-between border-b border-border/70 px-5 py-5 sm:px-6">
          <div className="space-y-1">
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              Recent Activity
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">
              Latest 20 platform-level events.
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

        {!dashboardQuery.isLoading &&
        !dashboardQuery.isError &&
        (dashboardQuery.data?.recentActivity.length ?? 0) === 0 ? (
          <ActivityEmptyState />
        ) : null}

        {!dashboardQuery.isLoading &&
        !dashboardQuery.isError &&
        (dashboardQuery.data?.recentActivity.length ?? 0) > 0 ? (
          <div className="divide-y divide-border/70">
            {dashboardQuery.data?.recentActivity.map((item) => (
              <button
                key={item.id}
                type="button"
                className="flex w-full cursor-pointer flex-col gap-2 px-5 py-4 text-left transition-colors duration-150 hover:bg-muted/30 sm:px-6"
                onClick={() => setSelectedActivity(item)}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    <p className="text-sm text-muted-foreground">{formatActivityMeta(item)}</p>
                  </div>
                  <time
                    className="shrink-0 text-xs font-medium text-muted-foreground"
                    dateTime={item.occurredAt}
                  >
                    {formatRelativeTime(item.occurredAt)}
                  </time>
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </Card>

      <Sheet
        open={selectedActivity != null}
        onOpenChange={(next) => {
          if (!next) {
            setSelectedActivity(null)
          }
        }}
      >
        <SheetContent className="w-full sm:max-w-lg">
          {selectedActivity ? (
            <>
              <SheetHeader className="border-b border-border/70 px-5 py-5">
                <SheetTitle>{selectedActivity.title}</SheetTitle>
                <SheetDescription>
                  {formatActivityMeta(selectedActivity)} •{' '}
                  {formatTimestamp(selectedActivity.occurredAt)}
                </SheetDescription>
              </SheetHeader>

              <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-foreground">Event Details</h4>
                  <dl className="space-y-3 text-sm">
                    <div className="grid gap-1">
                      <dt className="text-muted-foreground">Action</dt>
                      <dd className="font-medium text-foreground">{selectedActivity.action}</dd>
                    </div>
                    <div className="grid gap-1">
                      <dt className="text-muted-foreground">Actor</dt>
                      <dd className="font-medium text-foreground">{selectedActivity.actorName}</dd>
                    </div>
                    <div className="grid gap-1">
                      <dt className="text-muted-foreground">Target</dt>
                      <dd className="font-medium text-foreground">
                        {selectedActivity.targetEntity && selectedActivity.targetId != null
                          ? `${selectedActivity.targetEntity} #${selectedActivity.targetId}`
                          : '—'}
                      </dd>
                    </div>
                    <div className="grid gap-1">
                      <dt className="text-muted-foreground">University</dt>
                      <dd className="font-medium text-foreground">
                        {selectedActivity.universityName ?? '—'}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-foreground">Payload</h4>
                  <div className="rounded-lg border border-border/80 bg-muted/20 p-3">
                    <pre className="overflow-x-auto whitespace-pre-wrap break-words text-xs leading-6 text-muted-foreground">
                      {JSON.stringify(selectedActivity.details ?? {}, null, 2)}
                    </pre>
                  </div>
                </div>

                {selectedActivity.requestId != null ? (
                  <Button
                    type="button"
                    className="cursor-pointer"
                    onClick={() => {
                      setSelectedActivity(null)
                      openRegistrationQueue()
                    }}
                  >
                    Review registration request
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </section>
  )
}
