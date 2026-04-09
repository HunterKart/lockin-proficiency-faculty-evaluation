import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Users,
} from 'lucide-react'

import type { EvaluationExecutionRole, EvaluationOverviewPeriod } from '@/api/evaluations/execution'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

const ACTIVE_WINDOW_STORAGE_PREFIX = 'evaluation-window-banner:'

type DetailItem = {
  title: string
  description: string
  icon: typeof Lock
  iconClassName: string
}

function formatShortDate(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return 'N/A'
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  }).format(parsed)
}

function formatAssessmentPeriod(value: EvaluationOverviewPeriod['assessment_period']): string {
  return value === 'midterm' ? 'Midterm' : 'Final'
}

function formatTemplateMode(value: EvaluationOverviewPeriod['template_mode']): string {
  return value === 'shared' ? 'Shared form' : 'Separate forms'
}

function getPeriodHeading(period: EvaluationOverviewPeriod, activePeriodsCount: number): string {
  return activePeriodsCount === 1
    ? 'Evaluation window'
    : `${formatAssessmentPeriod(period.assessment_period)} evaluation`
}

function readHiddenState(storageKey: string): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  try {
    return window.localStorage.getItem(`${ACTIVE_WINDOW_STORAGE_PREFIX}${storageKey}`) === 'hidden'
  } catch {
    return false
  }
}

function writeHiddenState(storageKey: string, hidden: boolean): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    if (hidden) {
      window.localStorage.setItem(`${ACTIVE_WINDOW_STORAGE_PREFIX}${storageKey}`, 'hidden')
      return
    }
    window.localStorage.removeItem(`${ACTIVE_WINDOW_STORAGE_PREFIX}${storageKey}`)
  } catch {
    // Ignore browser storage failures and keep the banner session-local.
  }
}

function latestEndDate(periods: EvaluationOverviewPeriod[]): string {
  const latest = periods.reduce((selected, current) => {
    return new Date(current.end_at).getTime() > new Date(selected.end_at).getTime()
      ? current
      : selected
  })
  return formatShortDate(latest.end_at)
}

function getBannerSummary(
  role: EvaluationExecutionRole,
  activePeriods: EvaluationOverviewPeriod[],
) {
  const endDate = latestEndDate(activePeriods)
  if (activePeriods.length === 1) {
    return role === 'student'
      ? `Faculty evaluations are open now and close on ${endDate}. This page shows the classes you can answer right now.`
      : `Faculty evaluations are open now and close on ${endDate}. This page shows the teachers in your department you can review right now.`
  }

  return role === 'student'
    ? `${activePeriods.length} evaluation periods are open right now. This page only shows the classes you can answer right now.`
    : `${activePeriods.length} evaluation periods are open right now. This page only shows the teachers in your department you can review right now.`
}

function getDetailItems(role: EvaluationExecutionRole): DetailItem[] {
  if (role === 'student') {
    return [
      {
        title: 'Your answers stay private',
        description: 'Teachers will not see which student sent each response.',
        icon: Lock,
        iconClassName: 'text-emerald-600',
      },
      {
        title: 'Answer based on your own class experience',
        description: 'Think about what happened in class and keep your comments clear and honest.',
        icon: FileText,
        iconClassName: 'text-primary',
      },
      {
        title: 'Submitted forms cannot be changed',
        description: 'Please review your answers carefully before you send them.',
        icon: AlertTriangle,
        iconClassName: 'text-amber-600',
      },
    ]
  }

  return [
    {
      title: 'Only teachers from your department appear here',
      description: 'This queue is limited to the faculty members assigned to your department.',
      icon: Users,
      iconClassName: 'text-primary',
    },
    {
      title: 'Submitted forms stay read-only',
      description: 'If you need to check past submissions, open them from Evaluation History.',
      icon: Lock,
      iconClassName: 'text-emerald-600',
    },
    {
      title: 'Check the teacher details before sending',
      description: 'Please make sure you have the correct faculty record before you submit.',
      icon: AlertTriangle,
      iconClassName: 'text-amber-600',
    },
  ]
}

type EvaluatorActiveWindowBannerProps = {
  role: EvaluationExecutionRole
  activePeriods: EvaluationOverviewPeriod[]
  storageKey: string
}

export function EvaluatorActiveWindowBanner({
  role,
  activePeriods,
  storageKey,
}: EvaluatorActiveWindowBannerProps) {
  const [isHidden, setIsHidden] = useState(() => readHiddenState(storageKey))

  useEffect(() => {
    writeHiddenState(storageKey, isHidden)
  }, [isHidden, storageKey])

  const summaryCopy = useMemo(() => getBannerSummary(role, activePeriods), [activePeriods, role])
  const detailItems = useMemo(() => getDetailItems(role), [role])

  if (isHidden) {
    return (
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          className="h-10 rounded-lg bg-background px-4"
          onClick={() => setIsHidden(false)}
        >
          <Eye className="mr-2 size-4" />
          Show Active Evaluation Period
        </Button>
      </div>
    )
  }

  return (
    <Card className="border-blue-200/60 bg-blue-50/50 py-0 shadow-none dark:border-blue-900/40 dark:bg-blue-900/20">
      <CardContent className="flex flex-col items-start gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-900 dark:text-blue-300">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-blue-950 dark:text-blue-100">
              {activePeriods.length === 1
                ? 'Active Evaluation Period'
                : 'Active Evaluation Periods'}
            </h2>
            <p className="text-[13px] text-blue-800/80 dark:text-blue-300">{summaryCopy}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button
                type="button"
                variant="outline"
                className="h-10 shrink-0 bg-white font-medium shadow-sm dark:bg-transparent"
              >
                View Details
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-xl">
              <DialogHeader>
                <DialogTitle>Evaluation Period Information</DialogTitle>
              </DialogHeader>

              <div className="space-y-5 py-2">
                <div className="space-y-3">
                  {activePeriods.map((period) => (
                    <div
                      key={period.period_id}
                      className="rounded-lg border border-sky-200/70 bg-sky-50/70 p-4 text-sm text-sky-950 dark:border-sky-900/40 dark:bg-sky-900/20 dark:text-sky-100"
                    >
                      <div className="space-y-3">
                        <p className="font-semibold">
                          {getPeriodHeading(period, activePeriods.length)}
                        </p>

                        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)] sm:items-start">
                          <dt className="text-xs font-medium text-sky-800/80 dark:text-sky-200/80">
                            Academic term
                          </dt>
                          <dd className="leading-6">
                            {period.school_year_label ?? 'School year unavailable'} •{' '}
                            {period.semester} • {formatAssessmentPeriod(period.assessment_period)}
                          </dd>

                          <dt className="text-xs font-medium text-sky-800/80 dark:text-sky-200/80">
                            Schedule
                          </dt>
                          <dd className="leading-6">
                            {formatShortDate(period.start_at)} to {formatShortDate(period.end_at)}
                          </dd>

                          <dt className="text-xs font-medium text-sky-800/80 dark:text-sky-200/80">
                            Setup
                          </dt>
                          <dd className="leading-6">
                            {period.modality_label ?? 'Modality not specified'} •{' '}
                            {formatTemplateMode(period.template_mode)}
                          </dd>
                        </dl>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 text-sm">
                  {detailItems.map((item) => {
                    const Icon = item.icon
                    return (
                      <div
                        key={item.title}
                        className="flex items-start gap-3 rounded-md border p-3"
                      >
                        <Icon className={`mt-0.5 h-4 w-4 ${item.iconClassName}`} />
                        <div>
                          <p className="font-medium">{item.title}</p>
                          <p className="text-muted-foreground">{item.description}</p>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button">Close</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Button
            type="button"
            variant="ghost"
            className="h-10 shrink-0 px-3 text-blue-900/80 hover:bg-blue-100/60 hover:text-blue-950 dark:text-blue-200 dark:hover:bg-blue-900/30"
            onClick={() => setIsHidden(true)}
          >
            <EyeOff className="mr-2 size-4" />
            Hide
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

type EvaluatorQueueEmptyStateProps = {
  role: EvaluationExecutionRole
  mode: 'no-active' | 'recently-ended' | 'active-no-tasks'
  recentlyEndedPeriod?: EvaluationOverviewPeriod | null
  upcomingPeriods?: EvaluationOverviewPeriod[]
}

export function EvaluatorQueueEmptyState({
  role,
  mode,
  recentlyEndedPeriod = null,
  upcomingPeriods = [],
}: EvaluatorQueueEmptyStateProps) {
  const heading =
    mode === 'recently-ended'
      ? 'The evaluation period has ended'
      : mode === 'active-no-tasks'
        ? role === 'student'
          ? 'You have finished all your evaluations'
          : 'You have finished all your teacher evaluations'
        : role === 'student'
          ? 'No evaluations right now'
          : 'No faculty evaluations right now'

  const description =
    mode === 'recently-ended'
      ? 'The last evaluation period has closed. Submitted forms are now being processed.'
      : mode === 'active-no-tasks'
        ? role === 'student'
          ? 'You have already completed all evaluations assigned to you for this period.'
          : 'You have already completed all teacher evaluations assigned to you for this period.'
        : role === 'student'
          ? 'There are no ongoing evaluations for you right now.'
          : 'There are no ongoing faculty evaluations for you right now.'

  const helperCopy =
    mode === 'active-no-tasks'
      ? 'You do not need to do anything else right now. If more evaluations are assigned before the period ends, they will appear here.'
      : mode === 'recently-ended' && recentlyEndedPeriod
        ? `The last evaluation period ended on ${formatShortDate(recentlyEndedPeriod.end_at)}. Please wait for the next announcement in your school email.`
        : 'Please check again later and watch your school email for updates about the next evaluation period.'

  const Icon =
    mode === 'recently-ended'
      ? CalendarClock
      : mode === 'active-no-tasks'
        ? ClipboardList
        : BellRing

  return (
    <div className="space-y-5">
      <Card className="border-border bg-card shadow-sm">
        <CardContent className="mx-auto flex max-w-4xl flex-col items-center px-5 py-8 text-center sm:px-8">
          <div className="flex size-14 items-center justify-center rounded-xl bg-muted text-primary">
            <Icon className="size-6" />
          </div>
          <h2 className="mt-4 max-w-2xl text-2xl font-bold tracking-tight text-foreground sm:text-[2rem]">
            {heading}
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-muted-foreground sm:text-base">
            {description}
          </p>
          <div className="mt-5 max-w-2xl rounded-lg border border-border bg-muted/20 px-4 py-3 text-sm leading-6 text-muted-foreground">
            {helperCopy}
          </div>
        </CardContent>
      </Card>

      {mode === 'active-no-tasks' ? null : (
        <section className="space-y-4" aria-label="Upcoming evaluation schedules">
          <div>
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              Upcoming Evaluation Periods
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">
              These are the next evaluation periods announced by your school.
            </p>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <Table aria-label="Upcoming evaluation periods">
              <TableHeader>
                <TableRow className="bg-muted/20 hover:bg-muted/20">
                  <TableHead>Academic Term</TableHead>
                  <TableHead>Evaluation Period</TableHead>
                  <TableHead>Schedule</TableHead>
                  <TableHead>Setup</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upcomingPeriods.length > 0 ? (
                  upcomingPeriods.map((period) => (
                    <TableRow key={period.period_id}>
                      <TableCell>
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">
                            {period.school_year_label ?? 'School year unavailable'}
                          </p>
                          <p className="text-sm text-muted-foreground">{period.semester}</p>
                        </div>
                      </TableCell>
                      <TableCell className="font-medium text-foreground">
                        {formatAssessmentPeriod(period.assessment_period)} evaluation
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatShortDate(period.start_at)} to {formatShortDate(period.end_at)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {period.modality_label ?? 'Modality not specified'} •{' '}
                        {formatTemplateMode(period.template_mode)}
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={4} className="h-20 text-center text-muted-foreground">
                      There are no upcoming evaluation periods posted yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
    </div>
  )
}
