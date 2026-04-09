import type { JSX } from 'react'

import { Button } from '@/components/ui/button'
import type { NotificationsResponse } from '@/api/admin/registration'
import { cn } from '@/lib/utils'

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

function formatRelativeTime(value: string | null | undefined): string {
  if (!value) return '—'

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

function buildHeadline(actionType: string, content: string): string {
  const detail = content.includes(':') ? content.split(':').slice(1).join(':').trim() : content

  switch (actionType) {
    case 'UNIVERSITY_REQUEST_APPROVED':
      return `${detail} approved`
    case 'UNIVERSITY_REQUEST_REJECTED':
      return `${detail} rejected`
    case 'UNIVERSITY_REQUEST_CLAIMED':
      return `${detail} claimed for review`
    case 'UNIVERSITY_REQUEST_UNCLAIMED':
      return `${detail} returned to queue`
    case 'UNIVERSITY_CLAIM_EXPIRED':
      return `${detail} claim expired`
    case 'UNIVERSITY_REQUEST_SUBMITTED':
      return `New university registration: ${detail}`
    default:
      return content
  }
}

function buildPreview(actionType: string): string {
  switch (actionType) {
    case 'UNIVERSITY_REQUEST_APPROVED':
      return 'The registration request has been approved and the university can move into onboarding.'
    case 'UNIVERSITY_REQUEST_REJECTED':
      return 'The registration request was rejected and the review outcome has been recorded.'
    case 'UNIVERSITY_REQUEST_CLAIMED':
      return 'A platform administrator has started reviewing this registration request.'
    case 'UNIVERSITY_REQUEST_UNCLAIMED':
      return 'This request was returned to the shared queue and is ready for reassignment.'
    case 'UNIVERSITY_CLAIM_EXPIRED':
      return 'The active review claim expired, so the request is available in the queue again.'
    case 'UNIVERSITY_REQUEST_SUBMITTED':
      return 'A new university application has been submitted and is waiting in the review queue.'
    default:
      return 'This notification is available for review in the registration activity feed.'
  }
}

function getBadgePresentation(actionType: string): { label: string; className: string } {
  switch (actionType) {
    case 'UNIVERSITY_REQUEST_APPROVED':
      return {
        label: 'Approved',
        className: 'border-blue-200 bg-blue-50 text-blue-700',
      }
    case 'UNIVERSITY_REQUEST_REJECTED':
      return {
        label: 'Rejected',
        className: 'border-rose-200 bg-rose-50 text-rose-700',
      }
    case 'UNIVERSITY_REQUEST_CLAIMED':
      return {
        label: 'In Review',
        className: 'border-sky-200 bg-sky-50 text-sky-700',
      }
    case 'UNIVERSITY_REQUEST_UNCLAIMED':
      return {
        label: 'Returned',
        className: 'border-slate-200 bg-slate-50 text-slate-700',
      }
    case 'UNIVERSITY_CLAIM_EXPIRED':
      return {
        label: 'Expired',
        className: 'border-amber-200 bg-amber-50 text-amber-700',
      }
    case 'UNIVERSITY_REQUEST_SUBMITTED':
      return {
        label: 'Submitted',
        className: 'border-orange-200 bg-orange-50 text-orange-700',
      }
    default:
      return {
        label: 'Update',
        className: 'border-slate-200 bg-slate-50 text-slate-700',
      }
  }
}

export default function SuperAdminNotificationsPanel({
  response,
  isLoading = false,
  acknowledge,
  acknowledging = false,
}: SuperAdminNotificationsPanelProps): JSX.Element {
  const unreadItems =
    response?.items.filter((notification) => notification.status === 'unread') ?? []

  if (isLoading) {
    return (
      <div className="px-5 py-4 text-sm text-muted-foreground">Fetching notifications&hellip;</div>
    )
  }

  if (!response || unreadItems.length === 0) {
    return (
      <div className="px-5 py-4 text-sm text-muted-foreground">
        You&apos;re all caught up. We&apos;ll let you know here when something changes.
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul className="divide-y divide-border">
          {unreadItems.map((notification) => {
            const badge = getBadgePresentation(notification.actionType)

            return (
              <li key={notification.id} className="px-5 py-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className={cn(
                        'inline-flex rounded px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em]',
                        badge.className,
                      )}
                    >
                      {badge.label}
                    </span>
                    <time
                      className="shrink-0 text-sm text-muted-foreground"
                      dateTime={notification.createdAt ?? undefined}
                    >
                      {formatRelativeTime(notification.createdAt)}
                    </time>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[1.05rem] font-semibold leading-7 text-foreground">
                      {buildHeadline(notification.actionType, notification.content)}
                    </p>
                    <p className="line-clamp-2 text-sm leading-6 text-muted-foreground">
                      {buildPreview(notification.actionType)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-auto cursor-pointer px-0 py-0 text-sm font-semibold text-foreground hover:bg-transparent hover:text-primary"
                    disabled={acknowledging}
                    onClick={() => acknowledge(notification.id)}
                  >
                    Mark as read
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
