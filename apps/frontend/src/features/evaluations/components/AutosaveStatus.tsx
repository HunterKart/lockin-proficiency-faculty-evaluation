import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, CircleAlert, Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'

import { formatSavedTimestamp } from './autosave-time'
import type { AutosaveErrorReason, AutosavePhase } from './useAutosaveStatus'

type AutosaveStatusProps = {
  phase: AutosavePhase
  lastSavedAt: number | null
  errorReason?: AutosaveErrorReason | null
  errorMessage?: string | null
  onRetry?: () => void
  className?: string
}

export function AutosaveStatus({
  phase,
  lastSavedAt,
  errorReason = null,
  errorMessage = null,
  onRetry,
  className,
}: AutosaveStatusProps) {
  const [nowTs, setNowTs] = useState(() => Date.now())

  useEffect(() => {
    setNowTs(Date.now())
  }, [phase, lastSavedAt])

  useEffect(() => {
    if (phase !== 'saved') {
      return undefined
    }

    const timer = setInterval(() => {
      setNowTs(Date.now())
    }, 15_000)
    return () => clearInterval(timer)
  }, [phase])

  const content = useMemo(() => {
    if (phase === 'saving') {
      return {
        icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />,
        iconTone: 'bg-primary/10 text-primary',
        label: 'Saving...',
        extra: null as string | null,
      }
    }

    if (phase === 'unsaved') {
      return {
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
        iconTone: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
        label: 'Unsaved changes',
        extra: null as string | null,
      }
    }

    if (phase === 'error') {
      if (errorReason === 'blocked') {
        return {
          icon: <CircleAlert className="h-3.5 w-3.5" />,
          iconTone: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
          label: 'Autosave paused',
          extra: errorMessage ?? 'Resolve the current draft issue before autosave can continue.',
        }
      }

      return {
        icon: <CircleAlert className="h-3.5 w-3.5" />,
        iconTone:
          errorReason === 'offline'
            ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
            : 'bg-destructive/10 text-destructive',
        label: 'Save failed. Retry',
        extra: errorReason === 'offline' ? 'Reconnecting... Offline draft saved locally.' : null,
      }
    }

    return {
      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
      iconTone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
      label: formatSavedTimestamp(lastSavedAt, nowTs),
      extra: null as string | null,
    }
  }, [errorMessage, errorReason, lastSavedAt, nowTs, phase])

  const isRetryableError = phase === 'error' && errorReason !== 'blocked'

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'inline-flex min-h-10 items-center gap-2 rounded-full border border-border/70 bg-background/95 px-3 py-1.5 text-xs shadow-sm transition-all duration-200',
        className,
      )}
    >
      <span
        className={cn(
          'inline-flex h-6 w-6 items-center justify-center rounded-full',
          content.iconTone,
        )}
      >
        {content.icon}
      </span>
      <div className="min-w-0 text-left">
        {isRetryableError ? (
          <button
            type="button"
            onClick={onRetry}
            className="cursor-pointer font-semibold text-foreground underline-offset-2 hover:underline"
          >
            {content.label}
          </button>
        ) : (
          <p className="font-medium text-muted-foreground transition-colors duration-200">
            {content.label}
          </p>
        )}
        {content.extra ? (
          <p className="text-[11px] text-muted-foreground/85">{content.extra}</p>
        ) : null}
      </div>
    </div>
  )
}
