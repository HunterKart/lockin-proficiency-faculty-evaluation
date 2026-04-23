import { useEffect, useRef } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  acknowledgeAllNotifications,
  acknowledgeNotification,
  fetchNotifications,
  type NotificationListResponse,
} from '@/api/notifications'
import {
  refreshUniversitySetupImportViews,
  resolveUniversitySetupImportSourceQueryKeys,
} from '@/features/university-setup/components/import-refresh'

const DEFAULT_NOTIFICATION_POLL_INTERVAL = 5_000
const IMPORT_NOTIFICATION_EVENT_KEYS_STORAGE_KEY = 'university-setup-import-notification-events'
const ANALYSIS_NOTIFICATION_EVENT_KEYS_STORAGE_KEY = 'evaluation-analysis-notification-events'

type UseNotificationsOptions = {
  enabled?: boolean
}

function readSeenNotificationEventKeys(storageKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.sessionStorage.getItem(storageKey)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? new Set(parsed.filter((value): value is string => typeof value === 'string'))
      : new Set()
  } catch {
    return new Set()
  }
}

function persistSeenNotificationEventKey(storageKey: string, eventKey: string): void {
  if (typeof window === 'undefined' || eventKey.trim().length === 0) return
  try {
    const seen = readSeenNotificationEventKeys(storageKey)
    seen.add(eventKey)
    window.sessionStorage.setItem(storageKey, JSON.stringify([...seen]))
  } catch {
    // Ignore session storage failures. Toast de-duplication should not break notifications.
  }
}

export function useNotifications(limit = 20, options?: UseNotificationsOptions) {
  return useQuery({
    queryKey: ['notifications', { limit }],
    queryFn: () => fetchNotifications(limit),
    refetchInterval: DEFAULT_NOTIFICATION_POLL_INTERVAL,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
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
      const isImportNotification = notification.actionType.startsWith('UNIVERSITY_SETUP_IMPORT_')
      const isAnalysisNotification = notification.actionType.startsWith('EVALUATION_ANALYSIS_')
      if (!isImportNotification && !isAnalysisNotification) return
      const eventKey =
        typeof notification.metadata?.eventKey === 'string' ? notification.metadata.eventKey : null
      if (seenRef.current.has(notification.id)) return
      seenRef.current.add(notification.id)

      const storageKey = isAnalysisNotification
        ? ANALYSIS_NOTIFICATION_EVENT_KEYS_STORAGE_KEY
        : IMPORT_NOTIFICATION_EVENT_KEYS_STORAGE_KEY
      const hasShownToast =
        eventKey != null && readSeenNotificationEventKeys(storageKey).has(eventKey)
      if (!hasShownToast) {
        if (notification.actionType === 'UNIVERSITY_SETUP_IMPORT_COMPLETED') {
          toast.success(notification.content)
        } else if (notification.actionType === 'EVALUATION_ANALYSIS_RUN_FAILED') {
          toast.error(notification.content)
        } else if (
          notification.actionType === 'EVALUATION_ANALYSIS_RUN_COMPLETED_PARTIAL' ||
          notification.actionType === 'EVALUATION_ANALYSIS_RUN_QUEUED' ||
          notification.actionType === 'EVALUATION_ANALYSIS_RUN_STARTED'
        ) {
          toast.info(notification.content)
        } else if (
          notification.actionType === 'EVALUATION_ANALYSIS_RUN_COMPLETED' ||
          notification.actionType === 'EVALUATION_ANALYSIS_RESULTS_AVAILABLE'
        ) {
          toast.success(notification.content)
        } else {
          toast.error(notification.content)
        }
        if (eventKey != null) {
          persistSeenNotificationEventKey(storageKey, eventKey)
        }
      }

      if (isAnalysisNotification) {
        void Promise.resolve()
          .then(async () => {
            if (notification.metadata?.targetKind === 'analysis_results') {
              await queryClient.invalidateQueries({
                queryKey: ['evaluations', 'analysis', 'results'],
                exact: false,
                refetchType: 'all',
              })
            }
            await queryClient.invalidateQueries({
              queryKey: ['evaluations', 'analysis', 'runs'],
              exact: false,
              refetchType: 'all',
            })
          })
          .catch(() => {})
        return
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
    })
  }, [queryClient, response])
}

export type { NotificationListResponse }
