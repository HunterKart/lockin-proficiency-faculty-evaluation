import type { JSX } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import type { NotificationItem, NotificationListResponse } from '@/api/notifications'
import { useNotificationsOverlay } from '@/features/shell/NotificationsOverlayContext'
import { cn } from '@/lib/utils'

type NotificationsPanelProps = {
  response?: NotificationListResponse
  isLoading?: boolean
  isError?: boolean
  acknowledge: (id: number) => void
  acknowledging?: boolean
  acknowledgeFailed?: boolean
}

const badgeToneClassName: Record<string, string> = {
  danger:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300',
  info: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-300',
  neutral:
    'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300',
  success:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300',
  warning:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300',
}

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return '-'
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return '-'
  }
}

function formatRelativeTime(value: string | null | undefined): string {
  if (!value) return '-'

  try {
    const timestamp = new Date(value).getTime()
    const elapsed = timestamp - Date.now()
    const absMinutes = Math.abs(elapsed) / 60_000
    const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

    if (absMinutes < 60) {
      return formatter.format(Math.round(elapsed / 60_000), 'minute')
    }

    const absHours = absMinutes / 60
    if (absHours < 24) {
      return formatter.format(Math.round(elapsed / 3_600_000), 'hour')
    }

    const absDays = absHours / 24
    if (absDays < 7) {
      return formatter.format(Math.round(elapsed / 86_400_000), 'day')
    }

    return formatTimestamp(value)
  } catch {
    return formatTimestamp(value)
  }
}

function getBadgeClassName(tone: string): string {
  return badgeToneClassName[tone] ?? badgeToneClassName.neutral
}

export default function NotificationsPanel({
  response,
  isLoading = false,
  isError = false,
  acknowledge,
  acknowledging = false,
  acknowledgeFailed = false,
}: NotificationsPanelProps): JSX.Element {
  const navigate = useNavigate()
  const { closeOverlay } = useNotificationsOverlay()

  const handleOpen = async (notification: NotificationItem) => {
    if (!notification.actionPath) return

    await navigate({
      to: notification.actionPath,
      search: notification.actionSearch ?? {},
    } as {
      to: string
      search: Record<string, string>
    })
    closeOverlay()
  }

  if (isLoading) {
    return (
      <div className="px-5 py-4 text-sm text-muted-foreground">Fetching notifications&hellip;</div>
    )
  }

  if (isError) {
    return (
      <div className="px-5 py-4 text-sm text-muted-foreground">
        We couldn&apos;t load your notifications right now.
      </div>
    )
  }

  if (!response || response.items.length === 0) {
    return (
      <div className="px-5 py-4 text-sm text-muted-foreground">
        You&apos;re all caught up. We&apos;ll let you know here when something changes.
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-3 px-4 py-4">
          {acknowledgeFailed ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              We couldn&apos;t mark that notification as read. Try again.
            </div>
          ) : null}
          <ul className="space-y-3">
            {response.items.map((notification) => {
              const isUnread = notification.status === 'unread'
              return (
                <li
                  key={notification.id}
                  className={cn(
                    'rounded-md border border-border bg-background px-4 py-3.5 transition-colors duration-150',
                    !isUnread && 'bg-muted/30 text-muted-foreground',
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={cn(
                          'inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold',
                          getBadgeClassName(notification.badgeTone),
                        )}
                      >
                        {notification.badgeLabel}
                      </span>
                      <time
                        className="shrink-0 text-xs text-muted-foreground"
                        dateTime={notification.createdAt ?? undefined}
                      >
                        {formatRelativeTime(notification.createdAt)}
                      </time>
                    </div>
                    <div className="space-y-1.5">
                      <p
                        className={cn(
                          'text-sm font-semibold leading-6 text-foreground',
                          !isUnread && 'text-muted-foreground',
                        )}
                      >
                        {notification.title}
                      </p>
                      <p className="line-clamp-3 text-sm leading-6 text-muted-foreground">
                        {notification.content}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      {notification.actionPath ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-auto cursor-pointer px-0 py-0 text-sm font-semibold text-foreground hover:bg-transparent hover:text-primary"
                          onClick={() => {
                            handleOpen(notification).catch(() => {})
                          }}
                        >
                          {notification.actionLabel ?? 'Open'}
                        </Button>
                      ) : null}
                      {isUnread ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-auto cursor-pointer px-0 py-0 text-sm font-semibold text-foreground hover:bg-transparent hover:text-primary disabled:cursor-not-allowed disabled:text-muted-foreground"
                          disabled={acknowledging}
                          onClick={() => acknowledge(notification.id)}
                        >
                          Mark as read
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </div>
  )
}
