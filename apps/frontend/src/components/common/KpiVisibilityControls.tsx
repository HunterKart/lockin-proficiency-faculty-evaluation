import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type KpiVisibilityToggleButtonProps = {
  hidden: boolean
  isPending: boolean
  onToggle: (nextHidden: boolean) => void
  className?: string
  variant?: ComponentProps<typeof Button>['variant']
  size?: ComponentProps<typeof Button>['size']
}

export function KpiVisibilityToggleButton({
  hidden,
  isPending,
  onToggle,
  className,
  variant = 'outline',
  size = 'sm',
}: KpiVisibilityToggleButtonProps) {
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      onClick={() => onToggle(!hidden)}
      disabled={isPending}
    >
      {isPending ? 'Saving…' : hidden ? 'Show KPIs' : 'Hide KPIs'}
    </Button>
  )
}

type KpiHiddenInlineNoticeProps = {
  onShow: () => void
  isPending: boolean
  className?: string
}

export function KpiHiddenInlineNotice({
  onShow,
  isPending,
  className,
}: KpiHiddenInlineNoticeProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg border border-border bg-muted/10 px-3 py-2 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <p className="text-sm leading-6 text-muted-foreground">KPIs hidden.</p>
      <Button type="button" variant="outline" size="sm" onClick={onShow} disabled={isPending}>
        {isPending ? 'Saving…' : 'Show KPIs'}
      </Button>
    </div>
  )
}
