import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

type FiltersToolbarProps = {
  search: ReactNode
  filters: ReactNode
  className?: string
  searchClassName?: string
  filtersClassName?: string
}

export function FiltersToolbar({
  search,
  filters,
  className,
  searchClassName,
  filtersClassName,
}: FiltersToolbarProps) {
  return (
    <div className={cn('rounded-xl border border-border bg-muted/20 p-3', className)}>
      <div className="grid gap-3 xl:grid-cols-[minmax(22rem,34rem)_minmax(0,1fr)] xl:items-center">
        <div className={cn('min-w-0', searchClassName)}>{search}</div>
        <div
          className={cn(
            'flex flex-wrap items-center gap-2 xl:justify-end xl:pl-5',
            filtersClassName,
          )}
        >
          {filters}
        </div>
      </div>
    </div>
  )
}
