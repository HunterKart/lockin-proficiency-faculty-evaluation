import type { JSX } from 'react'

import { Button } from '@/components/ui/button'
import type { NotificationsResponse } from '@/api/admin/registration'

type SuperAdminNotificationsPanelProps = {
  response?: NotificationsResponse
  isLoading?: boolean
  acknowledge: (id: number) => void
  acknowledging?: boolean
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

export default function SuperAdminNotificationsPanel({
  response,
  isLoading = false,
  acknowledge,
  acknowledging = false,
}: SuperAdminNotificationsPanelProps): JSX.Element {
  if (isLoading) {
    return <div className="text-sm text-muted-foreground">Fetching notifications&hellip;</div>
  }

  if (!response || response.items.length === 0) {
    return (
      <div className="text-sm text-muted-foreground">
        You&apos;re all caught up. We&apos;ll let you know here when something changes.
      </div>
    )
  }

  return (
    <ul className="space-y-3">
      {response.items.map((notification) => {
        const isUnread = notification.status === 'unread'
        return (
          <li
            key={notification.id}
            className="rounded-xl border border-border bg-card p-3 shadow-sm"
          >
            <p className="text-sm font-medium text-foreground">{notification.content}</p>
            <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>{notification.actionType.replace(/_/g, ' ')}</span>
              <time dateTime={notification.createdAt ?? undefined}>
                {formatTimestamp(notification.createdAt)}
              </time>
            </div>
            {isUnread ? (
              <div className="mt-3 flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  className="cursor-pointer"
                  disabled={acknowledging}
                  onClick={() => acknowledge(notification.id)}
                >
                  Mark as read
                </Button>
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
