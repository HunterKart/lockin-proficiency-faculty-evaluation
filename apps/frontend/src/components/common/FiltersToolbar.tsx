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
    <div className={cn('rounded-xl border border-border/90 bg-card p-3.5 shadow-sm', className)}>
      <div className="grid gap-3.5 xl:grid-cols-[minmax(22rem,34rem)_minmax(0,1fr)] xl:items-center">
        <div className={cn('min-w-0', searchClassName)}>{search}</div>
        <div
          className={cn(
            'flex flex-wrap items-center gap-2.5 xl:justify-end xl:pl-5',
            filtersClassName,
          )}
        >
          {filters}
        </div>
      </div>
    </div>
  )
}
