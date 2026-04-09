import type { JSX, ReactNode } from 'react'
import { AlertTriangle, Info, Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'

type AnalysisSurfaceStateProps = {
  title: string
  description: string
  icon?: ReactNode
  tone?: 'default' | 'warning' | 'error'
  action?: ReactNode
  className?: string
}

export function AnalysisSurfaceState({
  title,
  description,
  icon,
  tone = 'default',
  action,
  className,
}: AnalysisSurfaceStateProps): JSX.Element {
  const toneClassName =
    tone === 'error'
      ? 'border-destructive/30 bg-destructive/10'
      : tone === 'warning'
        ? 'border-amber-200 bg-amber-50 dark:border-amber-500/25 dark:bg-amber-500/10'
        : 'border-border bg-card'

  return (
    <section className={cn('rounded-xl border px-5 py-5 shadow-sm', toneClassName, className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0 text-muted-foreground">
            {icon ?? <Info className="size-5" aria-hidden />}
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-foreground">{title}</h3>
            <p className="text-sm leading-6 text-muted-foreground">{description}</p>
          </div>
        </div>
        {action ? <div className="sm:pl-4">{action}</div> : null}
      </div>
    </section>
  )
}

export function AnalysisLoadingState({ label }: { label: string }): JSX.Element {
  return (
    <AnalysisSurfaceState
      title="Loading analysis data"
      description={label}
      icon={<Loader2 className="size-5 animate-spin" aria-hidden />}
    />
  )
}

export function AnalysisWarningState({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}): JSX.Element {
  return (
    <AnalysisSurfaceState
      title={title}
      description={description}
      tone="warning"
      icon={<AlertTriangle className="size-5" aria-hidden />}
      action={action}
    />
  )
}
