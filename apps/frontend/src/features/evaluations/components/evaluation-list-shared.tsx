import type { ReactNode } from 'react'
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  LayoutGrid,
  List,
  Search,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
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
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export type EvaluationStatusFilter = 'All' | 'Pending' | 'Completed'
export type EvaluationStatus = Exclude<EvaluationStatusFilter, 'All'>
export type EvaluationViewType = 'table' | 'card'

type EvaluationPageHeaderProps = {
  title: string
  subtitle: string
  completedCount: number
  totalRequired: number
  showProgress?: boolean
}

export function EvaluationPageHeader({
  title,
  subtitle,
  completedCount,
  totalRequired,
  showProgress = true,
}: EvaluationPageHeaderProps) {
  const progressPercentage =
    totalRequired > 0 ? Math.round((completedCount / totalRequired) * 100) : 0

  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div className="min-w-0">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          {title}
        </h1>
        <p className="max-w-4xl text-base leading-7 text-muted-foreground sm:text-lg">
          {subtitle}
        </p>
      </div>

      {showProgress ? (
        <div className="w-full shrink-0 rounded-xl border border-border bg-background px-4 py-2.5 shadow-sm md:w-64">
          <div className="mb-2 flex items-center justify-between text-[12px] font-semibold uppercase tracking-wider">
            <span className="text-muted-foreground">Evaluations Completed</span>
            <span className="text-[13px] font-bold text-primary">
              {completedCount}/{totalRequired}
            </span>
          </div>
          <Progress value={progressPercentage} className="mb-0.5 h-2 bg-muted" />
        </div>
      ) : null}
    </div>
  )
}

type ActiveEvaluationPeriodBannerProps = {
  semester: string
  academicYear: string
  endDate: string
  scope: string
  detailsContent: ReactNode
}

export function ActiveEvaluationPeriodBanner({
  semester,
  academicYear,
  endDate,
  scope,
  detailsContent,
}: ActiveEvaluationPeriodBannerProps) {
  return (
    <Card className="border-blue-200/60 bg-blue-50/50 py-0 shadow-none dark:border-blue-900/40 dark:bg-blue-900/20">
      <CardContent className="flex flex-col items-start gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-900 dark:text-blue-300">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-blue-950 dark:text-blue-100">
              Active Evaluation Period
            </h2>
            <p className="text-[13px] text-blue-800/80 dark:text-blue-300">
              Faculty evaluation for {semester} {academicYear} is now open. All evaluations must be
              submitted by {endDate}. {scope}
            </p>
          </div>
        </div>

        <Dialog>
          <DialogTrigger asChild>
            <Button
              variant="outline"
              className="h-10 shrink-0 bg-white font-medium shadow-sm dark:bg-transparent"
            >
              View Details
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Evaluation Period Information</DialogTitle>
            </DialogHeader>
            {detailsContent}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button">Close</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}

type EvaluationToolbarProps = {
  viewType: EvaluationViewType
  searchQuery: string
  statusFilter: EvaluationStatusFilter
  onViewChange: (value: EvaluationViewType) => void
  onSearchChange: (value: string) => void
  onStatusFilterChange: (value: EvaluationStatusFilter) => void
  sectionTitle?: string
}

export function EvaluationToolbar({
  viewType,
  searchQuery,
  statusFilter,
  onViewChange,
  onSearchChange,
  onStatusFilterChange,
  sectionTitle = 'My Evaluations',
}: EvaluationToolbarProps) {
  return (
    <>
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold tracking-tight text-foreground">{sectionTitle}</h2>
        <div className="flex items-center gap-1 rounded-md border bg-muted/40 p-1">
          <Button
            variant={viewType === 'table' ? 'secondary' : 'ghost'}
            size="icon"
            className="h-8 w-8"
            onClick={() => onViewChange('table')}
            aria-label="Table view"
          >
            <List className="h-4 w-4" />
          </Button>
          <Button
            variant={viewType === 'card' ? 'secondary' : 'ghost'}
            size="icon"
            className="h-8 w-8"
            onClick={() => onViewChange('card')}
            aria-label="Card view"
          >
            <LayoutGrid className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-4 rounded-lg border border-border bg-background/40 p-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-[420px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search evaluations"
            placeholder="Search by name or code"
            className="h-10 w-full rounded-md bg-background pl-9 placeholder:text-muted-foreground"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </div>
        <div className="w-full shrink-0 sm:w-[220px]">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                aria-label="Filter by status"
                className="h-10 w-full justify-between gap-2 rounded-md bg-background px-4 text-left font-normal shadow-sm"
              >
                <span className="truncate">
                  {statusFilter === 'All' ? 'Filter by Status' : statusFilter}
                </span>
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[220px]">
              <DropdownMenuItem onClick={() => onStatusFilterChange('All')}>
                All statuses
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onStatusFilterChange('Pending')}>
                Pending
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onStatusFilterChange('Completed')}>
                Completed
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </>
  )
}

type EvaluationStatusPillProps = {
  status: EvaluationStatus
  className?: string
}

export function EvaluationStatusPill({ status, className }: EvaluationStatusPillProps) {
  const isPending = status === 'Pending'

  return (
    <Badge
      variant="outline"
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium',
        isPending
          ? 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/50 dark:bg-orange-900/20 dark:text-orange-300'
          : 'border-green-200 bg-green-50 text-green-700 dark:border-green-900/50 dark:bg-green-900/20 dark:text-green-300',
        className,
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 shrink-0 rounded-full',
          isPending ? 'bg-orange-500' : 'bg-green-500',
        )}
      />
      {status}
    </Badge>
  )
}

type EvaluationActionProps = {
  status: EvaluationStatus
  canEvaluate: boolean
  onEvaluate: () => void
  onView: () => void
  evaluateDisabledMessage?: string
}

export function EvaluationAction({
  status,
  canEvaluate,
  onEvaluate,
  onView,
  evaluateDisabledMessage = 'Evaluation period is closed.',
}: EvaluationActionProps) {
  if (status === 'Pending') {
    if (canEvaluate) {
      return (
        <Button
          size="sm"
          className="h-8 min-w-[88px] font-medium"
          onClick={onEvaluate}
          aria-label="Evaluate"
        >
          Evaluate
        </Button>
      )
    }

    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span>
            <Button size="sm" className="h-8 min-w-[88px]" disabled aria-label="Evaluate">
              Evaluate
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>
          <p>{evaluateDisabledMessage}</p>
        </TooltipContent>
      </Tooltip>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-foreground"
          onClick={onView}
          aria-label="View evaluation"
        >
          <Eye className="h-4 w-4" />
          <span className="sr-only">View evaluation</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p>View Evaluation</p>
      </TooltipContent>
    </Tooltip>
  )
}

type EvaluationResultsFooterProps = {
  from: number
  to: number
  total: number
  currentPage?: number
  totalPages?: number
  onPageChange?: (page: number) => void
  onPreviousPage?: () => void
  onNextPage?: () => void
}

export function EvaluationResultsFooter({
  from,
  to,
  total,
  currentPage = 1,
  totalPages = 1,
  onPageChange,
  onPreviousPage,
  onNextPage,
}: EvaluationResultsFooterProps) {
  const pageTokens = Array.from(
    { length: Math.min(Math.max(totalPages, 1), 3) },
    (_, index) => index + 1,
  )

  return (
    <div className="flex items-center justify-between border-t border-border/50 px-2 py-4">
      <p className="text-sm text-muted-foreground">
        Showing {from} to {to} of {total} results
      </p>
      <nav aria-label="Pagination controls" className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          disabled={currentPage <= 1}
          aria-label="Previous page"
          onClick={onPreviousPage}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>

        {pageTokens.map((token) => (
          <Button
            key={token}
            variant={token === currentPage ? 'default' : 'outline'}
            size="sm"
            className="h-8 w-8 p-0"
            aria-label={`Page ${token}`}
            onClick={() => onPageChange?.(token)}
          >
            {token}
          </Button>
        ))}

        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          disabled={currentPage >= totalPages}
          aria-label="Next page"
          onClick={onNextPage}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </nav>
    </div>
  )
}
