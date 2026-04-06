import type { JSX } from 'react'

import type { RecentActivityItem } from '@/api/admin/dashboard'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

type SuperAdminRecentActivityDetailModalProps = {
  open: boolean
  item: RecentActivityItem | null
  onClose: () => void
}

type AdditionalDetailEntry = {
  label: string
  value: string
}

const NOISY_DETAIL_KEYS = new Set(['universityName', 'requestId', 'registration_request_id'])

function formatTimestamp(value: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return '—'
  }
}

function formatDetailLabel(key: string): string {
  const withSpaces = key
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
  if (withSpaces.length === 0) {
    return key
  }
  return withSpaces
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

function getAdditionalDetails(details: Record<string, unknown> | null): AdditionalDetailEntry[] {
  if (!details) {
    return []
  }

  const additional: AdditionalDetailEntry[] = []
  for (const [key, value] of Object.entries(details)) {
    if (NOISY_DETAIL_KEYS.has(key)) {
      continue
    }
    if (
      typeof value !== 'string' &&
      typeof value !== 'number' &&
      typeof value !== 'boolean'
    ) {
      continue
    }

    if (typeof value === 'string' && value.trim().length === 0) {
      continue
    }

    additional.push({
      label: formatDetailLabel(key),
      value: String(value),
    })
  }
  return additional
}

function DetailRow({
  label,
  value,
  valueClassName,
}: {
  label: string
  value: string
  valueClassName?: string
}): JSX.Element {
  return (
    <div className="grid min-w-0 grid-cols-[8rem_minmax(0,1fr)] gap-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn('min-w-0 break-words text-sm text-foreground', valueClassName)}>
        {value}
      </dd>
    </div>
  )
}

export default function SuperAdminRecentActivityDetailModal({
  open,
  item,
  onClose,
}: SuperAdminRecentActivityDetailModalProps): JSX.Element {
  const additionalDetails = getAdditionalDetails(item?.details ?? null)

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-md">
        {item ? (
          <>
            <DialogHeader className="space-y-1 text-left">
              <DialogTitle>Activity Details</DialogTitle>
              <DialogDescription>{item.title}</DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <dl className="space-y-2 overflow-hidden rounded-lg border border-border/70 bg-muted/20 p-4">
                <DetailRow label="Actor" value={item.actorName} />
                <DetailRow label="University" value={item.universityName ?? '—'} />
                <DetailRow label="Action" value={item.action} valueClassName="break-all" />
                <DetailRow label="Occurred At" value={formatTimestamp(item.occurredAt)} />
                <DetailRow
                  label="Target"
                  value={
                    item.targetEntity
                      ? `${item.targetEntity}${item.targetId !== null ? ` #${item.targetId}` : ''}`
                      : '—'
                  }
                />
                <DetailRow
                  label="Request ID"
                  value={item.requestId !== null ? String(item.requestId) : '—'}
                />
              </dl>

              <div className="space-y-2">
                <h4 className="text-sm font-semibold text-foreground">Additional Details</h4>
                {additionalDetails.length > 0 ? (
                  <dl className="space-y-2 overflow-hidden rounded-lg border border-border/70 bg-background p-4">
                    {additionalDetails.map((entry, index) => (
                      <DetailRow
                        key={`${entry.label}-${index}`}
                        label={entry.label}
                        value={entry.value}
                      />
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">No additional details.</p>
                )}
              </div>
            </div>
          </>
        ) : (
          <DialogHeader className="sr-only">
            <DialogTitle>Activity Details</DialogTitle>
            <DialogDescription>Activity details are unavailable.</DialogDescription>
          </DialogHeader>
        )}
      </DialogContent>
    </Dialog>
  )
}
