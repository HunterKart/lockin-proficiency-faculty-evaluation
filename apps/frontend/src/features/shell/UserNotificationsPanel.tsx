import type { JSX } from 'react'

import { Button } from '@/components/ui/button'
import type { NotificationListResponse } from '@/api/notifications'

type UserNotificationsPanelProps = {
  response?: NotificationListResponse
  isLoading?: boolean
  isError?: boolean
  acknowledge: (id: number) => void
  acknowledging?: boolean
  acknowledgeFailed?: boolean
}

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return '—'
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return '—'
  }
}

function formatAction(actionType: string): string {
  return actionType
    .replace(/EVALUATION_ASSIGNMENT_/g, '')
    .replace(/_/g, ' ')
    .toLowerCase()
}

export default function UserNotificationsPanel({
  response,
  isLoading = false,
  isError = false,
  acknowledge,
  acknowledging = false,
  acknowledgeFailed = false,
}: UserNotificationsPanelProps): JSX.Element {
  if (isLoading) {
    return <div className="text-sm text-muted-foreground">Fetching notifications&hellip;</div>
  }

  if (isError) {
    return (
      <div className="text-sm text-muted-foreground">
        We couldn&apos;t load your notifications right now.
      </div>
    )
  }

  if (!response || response.items.length === 0) {
    return (
      <div className="text-sm text-muted-foreground">
        You&apos;re all caught up. New assignment updates will appear here.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {acknowledgeFailed ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          We couldn&apos;t mark that notification as read. Try again.
        </div>
      ) : null}
      <ul className="divide-y divide-border">
        {response.items.map((notification) => {
          const isUnread = notification.status === 'unread'
          return (
            <li key={notification.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-6 text-foreground">{notification.content}</p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    {isUnread ? (
                      <span
                        aria-hidden="true"
                        className="inline-flex size-1.5 rounded-full bg-foreground/70"
                      />
                    ) : null}
                    <span>{formatAction(notification.actionType)}</span>
                    <span aria-hidden="true">•</span>
                    <time dateTime={notification.createdAt ?? undefined}>
                      {formatTimestamp(notification.createdAt)}
                    </time>
                  </div>
                </div>
                {isUnread ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 shrink-0 cursor-pointer px-2 text-xs"
                    disabled={acknowledging}
                    onClick={() => acknowledge(notification.id)}
                  >
                    Mark as read
                  </Button>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
