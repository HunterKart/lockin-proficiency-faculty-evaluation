import type { JSX } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export type TablePaginationState = {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

type TablePaginationProps = {
  pagination: TablePaginationState
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
  pageSizeOptions?: number[]
  className?: string
  disabled?: boolean
  isUpdating?: boolean
  updatingLabel?: string
  showFirstLastButtons?: boolean
}

const DEFAULT_PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum)
}

export function shouldRenderTablePagination(pagination: TablePaginationState): boolean {
  return pagination.totalItems > 0
}

export function TablePagination({
  pagination,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  className,
  disabled = false,
  isUpdating = false,
  updatingLabel = 'Updating...',
  showFirstLastButtons = true,
}: TablePaginationProps): JSX.Element {
  if (!shouldRenderTablePagination(pagination)) {
    return <></>
  }

  const totalPages = Math.max(pagination.totalPages, 0)
  const hasResults = pagination.totalItems > 0
  const currentPage = hasResults
    ? clamp(pagination.page, 1, Math.max(totalPages, 1))
    : Math.max(pagination.page, 1)

  const canGoToFirst = !disabled && hasResults && currentPage > 1
  const canGoToPrevious = canGoToFirst
  const canGoToNext = !disabled && hasResults && totalPages > 0 && currentPage < totalPages
  const canGoToLast = canGoToNext

  return (
    <div
      className={cn(
        'flex flex-col gap-3 text-sm leading-6 text-muted-foreground sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="table-pagination-page-size" className="font-medium">
          Rows per page
        </Label>
        <Select
          value={String(pagination.pageSize)}
          onValueChange={(value) => onPageSizeChange(Number(value))}
          disabled={disabled}
        >
          <SelectTrigger
            id="table-pagination-page-size"
            aria-label="Rows per page"
            size="sm"
            className="w-auto min-w-[4.5rem] shadow-sm"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent
            position="popper"
            className="w-[var(--radix-select-trigger-width)] min-w-[4.5rem]"
          >
            {pageSizeOptions.map((value) => (
              <SelectItem key={value} value={String(value)}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span>
          {hasResults
            ? `Page ${currentPage} of ${Math.max(totalPages, 1)} (${pagination.totalItems} total)`
            : '0 results'}
        </span>
        {isUpdating ? (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1"
          >
            <Skeleton className="h-2 w-2 rounded-full" />
            <Skeleton className="h-2 w-14 rounded-full" />
            <span className="text-xs leading-5 text-muted-foreground">{updatingLabel}</span>
          </span>
        ) : null}
        <div className="flex items-center gap-1">
          {showFirstLastButtons && canGoToFirst ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="px-3"
              onClick={() => onPageChange(1)}
              aria-label="Go to first page"
            >
              First
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="px-3"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={!canGoToPrevious}
            aria-label="Go to previous page"
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="px-3"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={!canGoToNext}
            aria-label="Go to next page"
          >
            Next
          </Button>
          {showFirstLastButtons && canGoToLast ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="px-3"
              onClick={() => onPageChange(Math.max(totalPages, 1))}
              aria-label="Go to last page"
            >
              Last
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
