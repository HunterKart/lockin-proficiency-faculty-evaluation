import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { AlertTriangle, FileText, MoreVertical, Upload } from 'lucide-react'

import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination } from '@/components/common/TablePagination'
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
import { useDebouncedValue } from '@/hooks/use-debounce'

type ActivityStatus = 'success' | 'failed' | 'processing'

type ModuleType =
  | 'Departments'
  | 'Users'
  | 'Subjects'
  | 'Offerings'
  | 'Enrollments'
  | 'Historical Data'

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
    id: '0',
    filename: 'enrollments_sy_2026_term1.csv',
    detail: 'Batch Import',
    module: 'Enrollments',
    user: 'Registrar Office',
    timestampIso: '2026-04-01T01:15:00.000Z',
    affectedRecords: 4862,
    status: 'success',
  },
  {
    id: '1',
    filename: 'historical_faculty_2025.zip',
    detail: 'Batch Import',
    module: 'Historical Data',
    user: 'Jane Doe',
    timestampIso: '2026-03-31T06:42:00.000Z',
    affectedRecords: 4250,
    status: 'success',
  },
  {
    id: '2',
    filename: 'users_q2_2026.csv',
    detail: 'Standard Upload',
    module: 'Users',
    user: 'Jane Doe',
    timestampIso: '2026-03-31T02:18:00.000Z',
    affectedRecords: 1240,
    status: 'success',
  },
  {
    id: '3',
    filename: 'subjects_q2_2026.csv',
    detail: 'Validation Failed',
    module: 'Subjects',
    user: 'Jane Doe',
    timestampIso: '2026-03-30T08:05:00.000Z',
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
    timestampIso: '2026-03-30T01:08:00.000Z',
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
  { value: 'Enrollments', label: 'Enrollments' },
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

export default function OnboardingActivityHistoryModal({
  open,
  initialSearch,
  onOpenChange,
}: {
  open: boolean
  initialSearch?: string
  onOpenChange: (next: boolean) => void
}): JSX.Element {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [moduleFilter, setModuleFilter] = useState<ModuleFilter>('all')
  const [dateRangeFilter, setDateRangeFilter] = useState<DateRangeFilter>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const debouncedSearch = useDebouncedValue(search, 250)

  useEffect(() => {
    if (!open) {
      return
    }

    setSearch(initialSearch ?? '')
    setStatusFilter('all')
    setModuleFilter('all')
    setDateRangeFilter('all')
    setPage(1)
  }, [initialSearch, open])

  const filtered = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase()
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
  }, [dateRangeFilter, debouncedSearch, moduleFilter, statusFilter])

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, pageSize, safePage])

  const rangeLabel = useMemo(() => {
    if (total === 0) return 'Showing 0 entries'
    const from = (safePage - 1) * pageSize + 1
    const to = Math.min(safePage * pageSize, total)
    return `Showing ${from}–${to} of ${total} entries`
  }, [pageSize, safePage, total])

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

            <div className="mt-5">
              <FiltersToolbar
                search={
                  <Input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value)
                      resetToFirstPage()
                    }}
                    placeholder="Search by filename, user, or upload detail..."
                    aria-label="Search onboarding activity"
                  />
                }
                filters={
                  <>
                    <StatusFilterDropdown
                      value={statusFilter}
                      options={STATUS_FILTERS}
                      allValue="all"
                      onValueChange={(next) => {
                        setStatusFilter(next)
                        resetToFirstPage()
                      }}
                      triggerPlaceholder="Filter by Status"
                      allOptionLabel="All statuses"
                      ariaLabel="Filter onboarding activity by status"
                    />
                    <StatusFilterDropdown
                      value={dateRangeFilter}
                      options={DATE_RANGE_FILTERS}
                      allValue="all"
                      onValueChange={(next) => {
                        setDateRangeFilter(next)
                        resetToFirstPage()
                      }}
                      triggerPlaceholder="Filter by Date"
                      allOptionLabel="All dates"
                      ariaLabel="Filter onboarding activity by date range"
                    />
                    <StatusFilterDropdown
                      value={moduleFilter}
                      options={MODULE_FILTERS}
                      allValue="all"
                      onValueChange={(next) => {
                        setModuleFilter(next)
                        resetToFirstPage()
                      }}
                      triggerPlaceholder="Filter by Module"
                      allOptionLabel="All modules"
                      ariaLabel="Filter onboarding activity by module"
                    />
                  </>
                }
              />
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

          <div className="border-t border-border p-4">
            <div className="mb-3 text-xs text-muted-foreground">{rangeLabel}</div>
            <TablePagination
              pagination={{
                page: safePage,
                pageSize,
                totalItems: total,
                totalPages,
              }}
              onPageChange={setPage}
              onPageSizeChange={(nextPageSize) => {
                setPageSize(nextPageSize)
                setPage(1)
              }}
              pageSizeOptions={[5, 10, 25]}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
