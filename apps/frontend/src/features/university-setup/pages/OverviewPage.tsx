import type { JSX } from 'react'
import { useMemo } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import {
  BookOpen,
  Building2,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Database,
  Eye,
  Link2,
  Upload,
  Users,
} from 'lucide-react'

import MetricCard from '@/components/common/MetricCard'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import OnboardingActivityHistoryModal from '@/features/university-setup/components/OnboardingActivityHistoryModal'

type SetupCardAction =
  | {
      type: 'view'
      view: string
    }
  | {
      type: 'history'
      activityQuery?: string
    }

type SetupCard = {
  key: string
  label: string
  count: number
  description: string
  icon: LucideIcon
  accentClassName: string
  iconContainerClassName: string
  iconClassName: string
  action: SetupCardAction
  actionLabel: string
  tooltip?: string
}

type ActivityStatus = 'success' | 'failed' | 'processing'

type ActivityRow = {
  id: string
  kind: 'enrollments' | 'users' | 'subjects' | 'departments' | 'historical'
  activity: string
  user: string
  timestampIso: string
  status: ActivityStatus
  detailSearch: string
}

const CARDS: SetupCard[] = [
  {
    key: 'departments',
    label: 'Departments',
    count: 12,
    description: 'Total academic departments configured for institutional setup.',
    icon: Building2,
    accentClassName: 'bg-sky-600 dark:bg-sky-400',
    iconContainerClassName: 'bg-sky-500/10',
    iconClassName: 'size-5 text-sky-700 dark:text-sky-200',
    action: { type: 'view', view: 'university_setup_departments_programs' },
    actionLabel: 'Open departments and programs setup',
  },
  {
    key: 'users',
    label: 'Users',
    count: 1240,
    description: 'Total users across student, faculty, and admin roles.',
    icon: Users,
    accentClassName: 'bg-indigo-600 dark:bg-indigo-400',
    iconContainerClassName: 'bg-indigo-500/10',
    iconClassName: 'size-5 text-indigo-700 dark:text-indigo-200',
    action: { type: 'view', view: 'university_setup_users' },
    actionLabel: 'Open users setup',
  },
  {
    key: 'subjects',
    label: 'Subjects',
    count: 350,
    description: 'Total subjects available for offerings, imports, and evaluation coverage.',
    icon: BookOpen,
    accentClassName: 'bg-violet-600 dark:bg-violet-400',
    iconContainerClassName: 'bg-violet-500/10',
    iconClassName: 'size-5 text-violet-700 dark:text-violet-200',
    action: { type: 'view', view: 'university_setup_subjects' },
    actionLabel: 'Open subjects setup',
  },
  {
    key: 'offerings',
    label: 'Offerings',
    count: 50,
    description: 'Active subject offerings currently available for operational use.',
    icon: Clock3,
    accentClassName: 'bg-amber-500 dark:bg-amber-400',
    iconContainerClassName: 'bg-amber-500/10',
    iconClassName: 'size-5 text-amber-700 dark:text-amber-200',
    action: { type: 'view', view: 'university_setup_subject_offerings' },
    actionLabel: 'Open subject offerings setup',
  },
  {
    key: 'enrollments',
    label: 'Enrollments',
    count: 4862,
    description:
      'Imported mappings linking students to enrolled subjects for evaluator eligibility.',
    icon: Link2,
    accentClassName: 'bg-emerald-600 dark:bg-emerald-400',
    iconContainerClassName: 'bg-emerald-500/10',
    iconClassName: 'size-5 text-emerald-700 dark:text-emerald-200',
    action: { type: 'history', activityQuery: 'enrollments_sy_2026_term1.csv' },
    actionLabel: 'Open enrollment import activity history',
    tooltip:
      'Enrollment data represents the relationship between students and their enrolled subjects. This mapping is used to determine which faculty members a student is eligible to evaluate.',
  },
  {
    key: 'historical',
    label: 'Historical Evaluations',
    count: 8,
    description:
      'Imported historical evaluation datasets retained for audit, archival review, and template mapping.',
    icon: Database,
    accentClassName: 'bg-slate-600 dark:bg-slate-400',
    iconContainerClassName: 'bg-slate-500/10',
    iconClassName: 'size-5 text-slate-700 dark:text-slate-200',
    action: { type: 'view', view: 'university_setup_historical_data' },
    actionLabel: 'Open historical evaluations setup',
  },
]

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

const RECENT_ACTIVITY: ActivityRow[] = [
  {
    id: '1',
    kind: 'enrollments',
    activity: 'Imported enrollments_sy_2026_term1.csv',
    user: 'Registrar Office',
    timestampIso: '2026-04-01T09:15:00+08:00',
    status: 'success',
    detailSearch: 'enrollments_sy_2026_term1.csv',
  },
  {
    id: '2',
    kind: 'historical',
    activity: 'Imported historical_faculty_2025.zip',
    user: 'Jane Doe',
    timestampIso: '2026-03-31T14:42:00+08:00',
    status: 'success',
    detailSearch: 'historical_faculty_2025.zip',
  },
  {
    id: '3',
    kind: 'users',
    activity: 'Imported users_q2_2026.csv',
    user: 'Jane Doe',
    timestampIso: '2026-03-31T10:18:00+08:00',
    status: 'success',
    detailSearch: 'users_q2_2026.csv',
  },
  {
    id: '4',
    kind: 'subjects',
    activity: 'Subject import validation failed',
    user: 'Jane Doe',
    timestampIso: '2026-03-30T16:05:00+08:00',
    status: 'failed',
    detailSearch: 'subjects_q2_2026.csv',
  },
  {
    id: '5',
    kind: 'departments',
    activity: 'Updated department mapping: College of Engineering',
    user: 'Admin User',
    timestampIso: '2026-03-30T09:08:00+08:00',
    status: 'processing',
    detailSearch: 'departments_programs_seed.csv',
  },
]

function iconForActivityKind(kind: ActivityRow['kind']) {
  if (kind === 'enrollments') return Link2
  if (kind === 'users') return Users
  if (kind === 'subjects') return BookOpen
  if (kind === 'departments') return Building2
  return Database
}

function formatActivityTimestamp(timestampIso: string): string {
  try {
    const date = new Date(timestampIso)
    if (Number.isNaN(date.getTime())) {
      return '—'
    }

    const dateLabel = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }).format(date)
    const timeLabel = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(date)

    return `${dateLabel} at ${timeLabel}`
  } catch {
    return '—'
  }
}

function getActivityStatusBadgeClassName(status: ActivityStatus): string {
  if (status === 'success') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  }

  if (status === 'failed') {
    return 'border-destructive/30 bg-destructive/10 text-destructive'
  }

  return 'border-primary/30 bg-primary/10 text-primary'
}

function getActivityStatusIcon(status: ActivityStatus): JSX.Element {
  if (status === 'success') {
    return <CheckCircle2 className="size-3.5" aria-hidden="true" />
  }

  if (status === 'failed') {
    return <CircleAlert className="size-3.5" aria-hidden="true" />
  }

  return <Upload className="size-3.5" aria-hidden="true" />
}

function getActivityIconContainerClassName(status: ActivityStatus): string {
  if (status === 'success') {
    return 'bg-primary/10 text-primary'
  }

  if (status === 'failed') {
    return 'bg-destructive/10 text-destructive'
  }

  return 'bg-primary/10 text-primary'
}

function ActivityStatusBadge({ status }: { status: ActivityStatus }): JSX.Element {
  const label = status === 'success' ? 'Success' : status === 'failed' ? 'Failed' : 'Processing'

  return (
    <Badge variant="outline" className={getActivityStatusBadgeClassName(status)}>
      {getActivityStatusIcon(status)}
      {label}
    </Badge>
  )
}

export default function OverviewPage(): JSX.Element {
  const navigate = useNavigate()
  const location = useRouterState({ select: (s) => s.location })
  const pathname = location.pathname
  const currentSearch = useMemo(() => searchToObject(location.search), [location.search])
  const onboardingHistoryOpen =
    currentSearch.onboardingHistory === '1' || currentSearch.onboardingHistory === 1
  const onboardingActivityQuery =
    typeof currentSearch.activityQuery === 'string' ? currentSearch.activityQuery : undefined

  const openOnboardingHistory = (activityQuery?: string) => {
    const nextSearch: Record<string, unknown> = {
      ...currentSearch,
      onboardingHistory: '1',
    }

    if (activityQuery) {
      nextSearch.activityQuery = activityQuery
    } else {
      delete nextSearch.activityQuery
    }

    navigate({
      to: pathname,
      search: nextSearch,
    } as { to: string; search: Record<string, unknown> })
  }

  const closeOnboardingHistory = () => {
    const nextSearch: Record<string, unknown> = { ...currentSearch }
    delete nextSearch.onboardingHistory
    delete nextSearch.activityQuery
    navigate({
      to: pathname,
      search: nextSearch,
    } as { to: string; search: Record<string, unknown> })
  }

  const handleCardAction = (card: SetupCard) => {
    if (card.action.type === 'history') {
      openOnboardingHistory(card.action.activityQuery)
      return
    }

    const nextSearch: Record<string, unknown> = {
      ...currentSearch,
      view: card.action.view,
    }
    delete nextSearch.onboardingHistory
    delete nextSearch.activityQuery

    navigate({
      to: pathname,
      search: nextSearch,
    } as { to: string; search: Record<string, unknown> })
  }

  return (
    <section aria-label="University setup overview" className="space-y-6 lg:space-y-7">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Overview"
        description="Review the current setup footprint, recent onboarding activity, and key configuration areas that require attention."
        actions={
          <Button type="button" variant="outline" onClick={() => openOnboardingHistory()}>
            View All History
          </Button>
        }
        contentClassName="space-y-2"
      />

      <section aria-label="Setup summary" className="space-y-4">
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
          {CARDS.map((card) => {
            const Icon = card.icon
            const cardNode = (
              <MetricCard
                title={card.label}
                value={card.count.toLocaleString()}
                icon={<Icon className={card.iconClassName} aria-hidden="true" />}
                accentClassName={card.accentClassName}
                iconContainerClassName={card.iconContainerClassName}
                className="h-full border-border/80"
                interactive
                onClick={() => handleCardAction(card)}
                ariaLabel={card.actionLabel}
              />
            )

            if (!card.tooltip) {
              return <div key={card.key}>{cardNode}</div>
            }

            return (
              <Tooltip key={card.key}>
                <TooltipTrigger asChild>{cardNode}</TooltipTrigger>
                <TooltipContent side="top" sideOffset={8} className="max-w-xs">
                  {card.tooltip}
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      </section>

      <section aria-label="Recent setup activity" className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-base font-semibold text-foreground">Recent Setup Activity</h3>
          <button
            type="button"
            onClick={() => openOnboardingHistory()}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            View All History
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          {RECENT_ACTIVITY.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <h3 className="text-lg font-semibold text-foreground">No recent setup activity</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                Recent setup actions will appear here.
              </p>
            </div>
          ) : (
            <Table aria-label="Recent setup activity" className="min-w-[54rem]">
              <TableHeader className="bg-primary/5">
                <TableRow className="hover:bg-primary/5">
                  <TableHead className="px-5 py-3">Activity</TableHead>
                  <TableHead className="px-5 py-3">User</TableHead>
                  <TableHead className="px-5 py-3">Date &amp; Time</TableHead>
                  <TableHead className="px-5 py-3">Status</TableHead>
                  <TableHead className="px-5 py-3 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="bg-background">
                {RECENT_ACTIVITY.map((row) => {
                  const KindIcon = iconForActivityKind(row.kind)
                  return (
                    <TableRow
                      key={row.id}
                      className="transition-colors duration-150 hover:bg-muted/30"
                    >
                      <TableCell className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex size-9 shrink-0 items-center justify-center rounded-full ${getActivityIconContainerClassName(row.status)}`}
                          >
                            <KindIcon className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground">{row.activity}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-4 text-muted-foreground">{row.user}</TableCell>
                      <TableCell className="px-5 py-4 text-muted-foreground">
                        <time dateTime={row.timestampIso}>
                          {formatActivityTimestamp(row.timestampIso)}
                        </time>
                      </TableCell>
                      <TableCell className="px-5 py-4">
                        <ActivityStatusBadge status={row.status} />
                      </TableCell>
                      <TableCell className="px-5 py-4 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-primary hover:bg-primary/10 hover:text-primary"
                          aria-label={`View details for ${row.activity}`}
                          onClick={() => openOnboardingHistory(row.detailSearch)}
                        >
                          <Eye className="mr-2 size-4" aria-hidden="true" />
                          Details
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </section>

      <OnboardingActivityHistoryModal
        open={!!onboardingHistoryOpen}
        initialSearch={onboardingActivityQuery}
        onOpenChange={(next) => {
          if (next) {
            openOnboardingHistory()
          } else {
            closeOnboardingHistory()
          }
        }}
      />
    </section>
  )
}
