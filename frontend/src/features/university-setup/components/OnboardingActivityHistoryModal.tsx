import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import { AlertTriangle, FileText, MoreVertical, Upload } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

type ActivityStatus = 'success' | 'failed' | 'processing'

type ModuleType = 'Departments' | 'Users' | 'Subjects' | 'Offerings' | 'Historical Data'

type ActivityRow = {
  id: string
  filename: string
  detail: string
  module: ModuleType
  user: string
  timestampIso: string
  affectedRecords: number
  status: ActivityStatus
}

type StatusFilter = ActivityStatus | 'all'

type ModuleFilter = ModuleType | 'all'

type DateRangeFilter = 'all' | 'last_7_days' | 'last_30_days'

const SAMPLE_ACTIVITY: ActivityRow[] = [
  {
    id: '1',
    filename: 'historical_2022.zip',
    detail: 'Batch Import',
    module: 'Historical Data',
    user: 'Jane Doe',
    timestampIso: '2023-10-24T03:30:00.000Z',
    affectedRecords: 4250,
    status: 'success',
  },
  {
    id: '2',
    filename: 'user_list_2023.csv',
    detail: 'Standard Upload',
    module: 'Users',
    user: 'Jane Doe',
    timestampIso: '2023-10-24T02:45:00.000Z',
    affectedRecords: 1240,
    status: 'success',
  },
  {
    id: '3',
    filename: 'subjects_q4.csv',
    detail: 'Validation Failed',
    module: 'Subjects',
    user: 'Jane Doe',
    timestampIso: '2023-10-23T06:15:00.000Z',
    affectedRecords: 0,
    status: 'failed',
  },
  {
    id: '4',
    filename: 'offerings_2023_final.xlsx',
    detail: 'Standard Upload',
    module: 'Offerings',
    user: 'Robert Smith',
    timestampIso: '2023-10-22T08:20:00.000Z',
    affectedRecords: 50,
    status: 'success',
  },
  {
    id: '5',
    filename: 'departments_programs_seed.csv',
    detail: 'Batch Import',
    module: 'Departments',
    user: 'Admin User',
    timestampIso: '2023-10-20T09:03:00.000Z',
    affectedRecords: 18,
    status: 'processing',
  },
  {
    id: '6',
    filename: 'subjects_repair_upload.csv',
    detail: 'Batch Import',
    module: 'Subjects',
    user: 'Jane Doe',
    timestampIso: '2023-10-18T12:10:00.000Z',
    affectedRecords: 342,
    status: 'success',
  },
  {
    id: '7',
    filename: 'users_delta_import.csv',
    detail: 'Batch Import',
    module: 'Users',
    user: 'Jane Doe',
    timestampIso: '2023-10-16T02:00:00.000Z',
    affectedRecords: 96,
    status: 'success',
  },
  {
    id: '8',
    filename: 'offerings_patch_upload.csv',
    detail: 'Validation Failed',
    module: 'Offerings',
    user: 'Admin User',
    timestampIso: '2023-10-12T05:25:00.000Z',
    affectedRecords: 0,
    status: 'failed',
  },
]

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'success', label: 'Success' },
  { value: 'failed', label: 'Failed' },
  { value: 'processing', label: 'Processing' },
]

const MODULE_FILTERS: Array<{ value: ModuleFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'Departments', label: 'Departments' },
  { value: 'Users', label: 'Users' },
  { value: 'Subjects', label: 'Subjects' },
  { value: 'Offerings', label: 'Offerings' },
  { value: 'Historical Data', label: 'Historical Data' },
]

const DATE_RANGE_FILTERS: Array<{ value: DateRangeFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'last_7_days', label: 'Last 7 days' },
  { value: 'last_30_days', label: 'Last 30 days' },
]

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function ModuleBadge({ module }: { module: ModuleType }): JSX.Element {
  return (
    <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
      {module}
    </span>
  )
}

function StatusBadge({ status }: { status: ActivityStatus }): JSX.Element {
  const config = useMemo(() => {
    if (status === 'success') {
      return { label: 'Success', className: 'bg-primary/10 text-primary' }
    }
    if (status === 'failed') {
      return { label: 'Failed', className: 'bg-destructive/10 text-destructive' }
    }
    return { label: 'Processing', className: 'bg-accent/60 text-accent-foreground' }
  }, [status])

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${config.className}`}
    >
      {config.label}
    </span>
  )
}

function iconForStatus(status: ActivityStatus) {
  if (status === 'failed') return AlertTriangle
  if (status === 'processing') return Upload
  return FileText
}

function FilterDropdown<T extends string>(props: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (next: T) => void
}): JSX.Element {
  const { label, value, options, onChange } = props
  const selectedLabel = options.find((o) => o.value === value)?.label ?? label

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="justify-between">
          <span className="text-muted-foreground">{label}:</span>
          <span className="ml-2 text-foreground">{selectedLabel}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onSelect={() => onChange(o.value)}>
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default function OnboardingActivityHistoryModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
}): JSX.Element {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [moduleFilter, setModuleFilter] = useState<ModuleFilter>('all')
  const [dateRangeFilter, setDateRangeFilter] = useState<DateRangeFilter>('all')
  const [page, setPage] = useState(1)

  const pageSize = 4

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    const now = new Date()

    return SAMPLE_ACTIVITY.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false
      if (moduleFilter !== 'all' && row.module !== moduleFilter) return false

      if (dateRangeFilter !== 'all') {
        const rowDate = new Date(row.timestampIso)
        const days = dateRangeFilter === 'last_7_days' ? 7 : 30
        const start = new Date(now)
        start.setDate(start.getDate() - days)
        if (rowDate < start) return false
      }

      if (!query) return true
      return (
        row.filename.toLowerCase().includes(query) ||
        row.user.toLowerCase().includes(query) ||
        row.detail.toLowerCase().includes(query)
      )
    })
  }, [dateRangeFilter, moduleFilter, search, statusFilter])

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, safePage])

  const rangeLabel = useMemo(() => {
    if (total === 0) return 'Showing 0 entries'
    const from = (safePage - 1) * pageSize + 1
    const to = Math.min(safePage * pageSize, total)
    return `Showing ${from}–${to} of ${total} entries`
  }, [safePage, total])

  const pagesToShow = useMemo(() => {
    const res: number[] = []
    for (let i = 1; i <= totalPages; i += 1) res.push(i)
    return res.slice(0, 6)
  }, [totalPages])

  const resetToFirstPage = () => setPage(1)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100%-2rem)] w-full sm:max-w-6xl h-[calc(100vh-2rem)] sm:h-[calc(100vh-4rem)] overflow-hidden p-0">
        <div className="flex h-full flex-col">
          <div className="border-b border-border p-6">
            <DialogHeader className="space-y-1 text-left">
              <DialogTitle>Onboarding Activity History</DialogTitle>
              <DialogDescription>
                View and track all data import activities across the institution.
              </DialogDescription>
            </DialogHeader>

            <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="w-full lg:max-w-md">
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    resetToFirstPage()
                  }}
                  placeholder="Search by filename, user..."
                  aria-label="Search onboarding activity"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <FilterDropdown
                  label="Status"
                  value={statusFilter}
                  options={STATUS_FILTERS}
                  onChange={(next) => {
                    setStatusFilter(next)
                    resetToFirstPage()
                  }}
                />
                <FilterDropdown
                  label="Date Range"
                  value={dateRangeFilter}
                  options={DATE_RANGE_FILTERS}
                  onChange={(next) => {
                    setDateRangeFilter(next)
                    resetToFirstPage()
                  }}
                />
                <FilterDropdown
                  label="Module"
                  value={moduleFilter}
                  options={MODULE_FILTERS}
                  onChange={(next) => {
                    setModuleFilter(next)
                    resetToFirstPage()
                  }}
                />
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-6">
            <div className="overflow-hidden rounded-xl border border-border bg-background">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Activity / Filename</TableHead>
                    <TableHead>Module Type</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Date &amp; Time</TableHead>
                    <TableHead>Affected Records</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageItems.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="p-6 text-center text-sm text-muted-foreground"
                      >
                        No activity entries match your filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    pageItems.map((row) => {
                      const Icon = iconForStatus(row.status)
                      return (
                        <TableRow key={row.id}>
                          <TableCell>
                            <div className="flex items-start gap-3">
                              <span
                                className={`mt-0.5 flex size-9 items-center justify-center rounded-full ${
                                  row.status === 'failed'
                                    ? 'bg-destructive/10 text-destructive'
                                    : 'bg-accent/60 text-accent-foreground'
                                }`}
                              >
                                <Icon className="size-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-medium text-foreground">
                                  {row.filename}
                                </p>
                                <p className="text-xs text-muted-foreground">{row.detail}</p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <ModuleBadge module={row.module} />
                          </TableCell>
                          <TableCell className="text-muted-foreground">{row.user}</TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatDateTime(row.timestampIso)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {row.affectedRecords.toLocaleString()} rows
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={row.status} />
                          </TableCell>
                          <TableCell className="text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label="Open activity actions"
                                >
                                  <MoreVertical className="size-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem disabled>View Details</DropdownMenuItem>
                                <DropdownMenuItem disabled>Download Log</DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem disabled>Retry Import</DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-border p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">{rangeLabel}</p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              {pagesToShow.map((p) => (
                <Button
                  key={p}
                  size="sm"
                  variant={p === safePage ? 'default' : 'outline'}
                  className="min-w-9"
                  onClick={() => setPage(p)}
                >
                  {p}
                </Button>
              ))}
              <Button
                size="sm"
                variant="outline"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
