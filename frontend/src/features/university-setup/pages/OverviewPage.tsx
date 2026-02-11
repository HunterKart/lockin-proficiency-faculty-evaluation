import type { JSX } from 'react'
import { useMemo } from 'react'

import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Archive,
  BookOpen,
  Building2,
  Clock,
  MoreVertical,
  Upload,
  Users,
  AlertTriangle,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import OnboardingActivityHistoryModal from '@/features/university-setup/components/OnboardingActivityHistoryModal'

type SetupCard = {
  key: string
  label: string
  count: number
  icon: (props: { className?: string }) => JSX.Element
  view: string
}

type ActivityStatus = 'success' | 'failed' | 'processing'

type ActivityRow = {
  id: string
  kind: 'import' | 'update' | 'archive' | 'failed'
  activity: string
  user: string
  timestamp: string
  status: ActivityStatus
}

const CARDS: SetupCard[] = [
  {
    key: 'departments',
    label: 'Departments',
    count: 12,
    icon: (props) => <Building2 className={props.className} />,
    view: 'university_setup_departments_programs',
  },
  {
    key: 'users',
    label: 'Users',
    count: 1240,
    icon: (props) => <Users className={props.className} />,
    view: 'university_setup_users',
  },
  {
    key: 'subjects',
    label: 'Subjects',
    count: 350,
    icon: (props) => <BookOpen className={props.className} />,
    view: 'university_setup_subjects',
  },
  {
    key: 'offerings',
    label: 'Offerings',
    count: 50,
    icon: (props) => <Clock className={props.className} />,
    view: 'university_setup_subject_offerings',
  },
  {
    key: 'historical',
    label: 'Historical Data',
    count: 8,
    icon: (props) => <Archive className={props.className} />,
    view: 'university_setup_historical_data',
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
    kind: 'import',
    activity: 'Imported historical_2022.zip',
    user: 'Jane Doe',
    timestamp: 'Oct 24, 2023 at 11:30 AM',
    status: 'success',
  },
  {
    id: '2',
    kind: 'import',
    activity: 'Imported user_list_2023.csv',
    user: 'Jane Doe',
    timestamp: 'Oct 24, 2023 at 10:45 AM',
    status: 'success',
  },
  {
    id: '3',
    kind: 'failed',
    activity: 'Failed Subject Import',
    user: 'Jane Doe',
    timestamp: 'Oct 23, 2023 at 2:15 PM',
    status: 'failed',
  },
  {
    id: '4',
    kind: 'update',
    activity: 'Updated Department: College of Engineering',
    user: 'Admin User',
    timestamp: 'Oct 23, 2023 at 9:08 AM',
    status: 'processing',
  },
]

function iconForActivityKind(kind: ActivityRow['kind']) {
  if (kind === 'import') return Upload
  if (kind === 'update') return Building2
  if (kind === 'archive') return Archive
  return AlertTriangle
}

function StatusBadge({ status }: { status: ActivityStatus }): JSX.Element {
  const config = useMemo(() => {
    if (status === 'success') {
      return {
        label: 'Success',
        className: 'bg-primary/10 text-primary',
      }
    }
    if (status === 'failed') {
      return { label: 'Failed', className: 'bg-destructive/10 text-destructive' }
    }
    return {
      label: 'Processing',
      className: 'bg-accent/60 text-accent-foreground',
    }
  }, [status])

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${config.className}`}
    >
      {config.label}
    </span>
  )
}

export default function OverviewPage(): JSX.Element {
  const navigate = useNavigate()
  const location = useRouterState({ select: (s) => s.location })
  const pathname = location.pathname
  const currentSearch = useMemo(() => searchToObject(location.search), [location.search])
  const onboardingHistoryOpen =
    currentSearch.onboardingHistory === '1' || currentSearch.onboardingHistory === 1

  const openOnboardingHistory = () => {
    navigate({
      to: pathname,
      search: { ...currentSearch, onboardingHistory: '1' },
    } as { to: string; search: Record<string, unknown> })
  }

  const closeOnboardingHistory = () => {
    const nextSearch = { ...currentSearch }
    delete nextSearch.onboardingHistory
    navigate({
      to: pathname,
      search: nextSearch,
    } as { to: string; search: Record<string, unknown> })
  }

  return (
    <section aria-label="University setup overview" className="space-y-8">
      <header className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          UNIVERSITY SETUP OVERVIEW
        </h2>
        <p className="text-sm text-muted-foreground">
          Manage your institution’s data import status and configuration.
        </p>
      </header>

      <section aria-label="Setup summary" className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {CARDS.map((card) => {
            const Icon = card.icon
            return (
              <Link
                key={card.key}
                to={pathname}
                search={{ view: card.view }}
                className="group rounded-xl bg-accent/45 p-4 shadow-none transition-colors hover:bg-accent/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-center gap-3">
                  <div className="flex size-11 items-center justify-center rounded-full bg-background">
                    <Icon className="size-5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold tracking-wide text-muted-foreground">
                      {card.label.toUpperCase()}
                    </p>
                    <p className="mt-0.5 text-lg font-semibold text-foreground">
                      {card.count.toLocaleString()}
                    </p>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      </section>

      <section aria-label="Recent setup activity" className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-base font-semibold text-foreground">Recent Setup Activity</h3>
          <button
            type="button"
            onClick={openOnboardingHistory}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            View All History
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Activity</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Date &amp; Time</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {RECENT_ACTIVITY.map((row) => {
                const KindIcon = iconForActivityKind(row.kind)
                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span
                          className={`flex size-8 items-center justify-center rounded-full ${
                            row.kind === 'failed'
                              ? 'bg-destructive/10 text-destructive'
                              : 'bg-accent/60 text-accent-foreground'
                          }`}
                        >
                          <KindIcon className="size-4" />
                        </span>
                        <span className="font-medium text-foreground">{row.activity}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{row.user}</TableCell>
                    <TableCell className="text-muted-foreground">{row.timestamp}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon" variant="ghost" aria-label="Open activity actions">
                            <MoreVertical className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem disabled>View details</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem disabled>Download related file</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      <OnboardingActivityHistoryModal
        open={!!onboardingHistoryOpen}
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
