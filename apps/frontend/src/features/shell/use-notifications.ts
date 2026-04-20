import { useEffect, useRef } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  acknowledgeNotification,
  acknowledgeAllNotifications,
  fetchNotifications,
  type NotificationListResponse,
} from '@/api/notifications'
import {
  refreshUniversitySetupImportViews,
  resolveUniversitySetupImportSourceQueryKeys,
} from '@/features/university-setup/components/import-refresh'

const DEFAULT_NOTIFICATION_POLL_INTERVAL = 15_000
const IMPORT_NOTIFICATION_EVENT_KEYS_STORAGE_KEY = 'university-setup-import-notification-events'

type UseNotificationsOptions = {
  enabled?: boolean
}

function readSeenImportNotificationEventKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.sessionStorage.getItem(IMPORT_NOTIFICATION_EVENT_KEYS_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? new Set(parsed.filter((value): value is string => typeof value === 'string'))
      : new Set()
  } catch {
    return new Set()
  }
}

function persistSeenImportNotificationEventKey(eventKey: string): void {
  if (typeof window === 'undefined' || eventKey.trim().length === 0) return
  try {
    const seen = readSeenImportNotificationEventKeys()
    seen.add(eventKey)
    window.sessionStorage.setItem(
      IMPORT_NOTIFICATION_EVENT_KEYS_STORAGE_KEY,
      JSON.stringify([...seen]),
    )
  } catch {
    // Ignore session storage failures. Toast de-duplication should not break notifications.
  }
}

export function useNotifications(limit = 20, options?: UseNotificationsOptions) {
  return useQuery({
    queryKey: ['notifications', { limit }],
    queryFn: () => fetchNotifications(limit),
    refetchInterval: DEFAULT_NOTIFICATION_POLL_INTERVAL,
    staleTime: DEFAULT_NOTIFICATION_POLL_INTERVAL / 2,
    enabled: options?.enabled ?? true,
  })
}

export function useAcknowledgeNotification() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) => acknowledgeNotification(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'], exact: false })
    },
  })
}

export function useAcknowledgeAllNotifications() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: acknowledgeAllNotifications,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'], exact: false })
    },
  })
}

export function useUserNotificationToasts(response: NotificationListResponse | undefined) {
  const queryClient = useQueryClient()
  const seenRef = useRef<Set<number>>(new Set())

  useEffect(() => {
    if (!response?.items) return

    response.items.forEach((notification) => {
      if (notification.status !== 'unread') return
      if (!notification.actionType.startsWith('UNIVERSITY_SETUP_IMPORT_')) return
      const eventKey =
        typeof notification.metadata?.eventKey === 'string' ? notification.metadata.eventKey : null
      if (seenRef.current.has(notification.id)) return
      seenRef.current.add(notification.id)

      const hasShownToast = eventKey != null && readSeenImportNotificationEventKeys().has(eventKey)
      if (!hasShownToast) {
        if (notification.actionType === 'UNIVERSITY_SETUP_IMPORT_COMPLETED') {
          toast.success(notification.content)
        } else {
          toast.error(notification.content)
        }
        if (eventKey != null) {
          persistSeenImportNotificationEventKey(eventKey)
        }
      }

      const importType =
        typeof notification.metadata?.importType === 'string'
          ? notification.metadata.importType
          : null
      const sourceQueryKeys =
        importType != null ? resolveUniversitySetupImportSourceQueryKeys(importType) : null
      if (sourceQueryKeys != null && sourceQueryKeys.length > 0) {
        const [sourceQueryKey, ...additionalSourceQueryKeys] = sourceQueryKeys
        void Promise.resolve()
          .then(() =>
            refreshUniversitySetupImportViews({
              queryClient,
              sourceQueryKey,
              additionalSourceQueryKeys,
              includeReadiness: true,
            }),
          )
          .catch(() => {})
      } else {
        void Promise.resolve()
          .then(() =>
            queryClient.invalidateQueries({
              queryKey: ['university-setup', 'imports', 'overview'],
              exact: true,
              refetchType: 'all',
            }),
          )
          .catch(() => {})
      }

      void Promise.resolve()
        .then(() => acknowledgeNotification(notification.id))
        .then(() => queryClient.invalidateQueries({ queryKey: ['notifications'], exact: false }))
        .catch(() => {})
    })
  }, [queryClient, response])
}

export type { NotificationListResponse }
