import type { JSX, ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type OperationalDataEmptyStateProps = {
  title: string
  description: string
  icon?: ReactNode
  className?: string
  actionLabel?: string
  onAction?: () => void
  actionVariant?: 'default' | 'outline'
}

export function OperationalDataEmptyState({
  title,
  description,
  icon,
  className,
  actionLabel,
  onAction,
  actionVariant = 'default',
}: OperationalDataEmptyStateProps): JSX.Element {
  return (
    <div
      className={cn(
        'mx-auto flex max-w-md flex-col items-center justify-center gap-3 px-6 py-14 text-center',
        className,
      )}
    >
      {icon ? (
        <div className="grid size-12 place-items-center rounded-lg bg-muted/40 text-muted-foreground">
          {icon}
        </div>
      ) : null}
      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">{title}</p>
        <p className="text-sm leading-6 text-muted-foreground">{description}</p>
      </div>
      {actionLabel && onAction ? (
        <Button type="button" variant={actionVariant} onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  )
}
