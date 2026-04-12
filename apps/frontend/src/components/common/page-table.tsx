import type { CSSProperties, JSX, ReactNode } from 'react'

import { TableCell, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

export const DEFAULT_PAGE_TABLE_PAGE_SIZE = 5
const PAGE_TABLE_ROW_HEIGHT_PX = 56

function buildPageTableBodyStyle(pageSize: number): CSSProperties {
  return {
    minHeight: `${Math.max(1, pageSize) * PAGE_TABLE_ROW_HEIGHT_PX}px`,
  }
}

export function PageTableStateCard({
  pageSize = DEFAULT_PAGE_TABLE_PAGE_SIZE,
  className,
  children,
}: {
  pageSize?: number
  className?: string
  children: ReactNode
}): JSX.Element {
  return (
    <div
      className={cn('flex items-center justify-center px-4 py-4', className)}
      style={buildPageTableBodyStyle(pageSize)}
    >
      {children}
    </div>
  )
}

export function PageTableMessageRow({
  colSpan,
  pageSize = DEFAULT_PAGE_TABLE_PAGE_SIZE,
  className,
  children,
}: {
  colSpan: number
  pageSize?: number
  className?: string
  children: ReactNode
}): JSX.Element {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className={cn('p-0', className)}>
        <PageTableStateCard pageSize={pageSize}>{children}</PageTableStateCard>
      </TableCell>
    </TableRow>
  )
}

export function PageTableFillerRows({
  colSpan,
  rowCount,
  pageSize,
}: {
  colSpan: number
  rowCount: number
  pageSize: number
}): JSX.Element[] {
  const fillerCount = Math.max(pageSize - rowCount, 0)
  return Array.from({ length: fillerCount }, (_, index) => (
    <TableRow
      key={`page-table-filler-${index}`}
      aria-hidden="true"
      className="hover:bg-transparent"
    >
      <TableCell colSpan={colSpan} className="h-14 p-0" />
    </TableRow>
  ))
}
