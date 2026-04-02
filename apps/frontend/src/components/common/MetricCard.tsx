import type { JSX, ReactNode } from 'react'

import { cn } from '@/lib/utils'

type MetricCardProps = {
  title: string
  value: ReactNode
  icon: ReactNode
  accentClassName: string
  iconContainerClassName: string
  valueClassName?: string
  titleClassName?: string
  context?: ReactNode
  contextClassName?: string
  className?: string
  bodyClassName?: string
  interactive?: boolean
  onClick?: () => void
  ariaLabel?: string
}

export default function MetricCard({
  title,
  value,
  icon,
  accentClassName,
  iconContainerClassName,
  valueClassName,
  titleClassName,
  context,
  contextClassName,
  className,
  bodyClassName,
  interactive = false,
  onClick,
  ariaLabel,
}: MetricCardProps): JSX.Element {
  const content = (
    <>
      <span aria-hidden="true" className={cn('absolute inset-x-0 top-0 h-1', accentClassName)} />
      <div className={cn('flex flex-col gap-4 px-5 py-5', bodyClassName)}>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <p className={cn('text-sm font-semibold text-foreground/80', titleClassName)}>
              {title}
            </p>
            <p
              className={cn(
                'text-3xl font-semibold tracking-tight text-foreground sm:text-[2.15rem]',
                valueClassName,
              )}
            >
              {value}
            </p>
            {context ? (
              <div className={cn('text-sm leading-6 text-muted-foreground', contextClassName)}>
                {context}
              </div>
            ) : null}
          </div>
          <span
            className={cn(
              'inline-flex size-11 shrink-0 items-center justify-center rounded-lg',
              iconContainerClassName,
            )}
          >
            {icon}
          </span>
        </div>
      </div>
    </>
  )

  if (interactive && onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? title}
        className={cn(
          'relative w-full overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm transition-colors duration-150 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        {content}
      </button>
    )
  }

  return (
    <article
      className={cn(
        'relative overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm',
        className,
      )}
    >
      {content}
    </article>
  )
}
