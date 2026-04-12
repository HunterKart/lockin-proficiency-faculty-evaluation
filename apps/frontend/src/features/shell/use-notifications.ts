import { useEffect, useRef } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  acknowledgeAllNotifications,
  acknowledgeNotification,
  fetchNotifications,
  type NotificationListResponse,
} from '@/api/notifications'

const DEFAULT_NOTIFICATION_POLL_INTERVAL = 15_000

type UseNotificationsOptions = {
  enabled?: boolean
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
      if (seenRef.current.has(notification.id)) return

      if (notification.actionType === 'UNIVERSITY_SETUP_IMPORT_COMPLETED') {
        toast.success(notification.content)
      } else {
        toast.error(notification.content)
      }
      queryClient.invalidateQueries({ queryKey: ['university-setup', 'users'] }).catch(() => {})
      queryClient
        .invalidateQueries({ queryKey: ['university-setup', 'historical-evaluation-archives'] })
        .catch(() => {})
      queryClient
        .invalidateQueries({ queryKey: ['university-setup', 'imports', 'overview'] })
        .catch(() => {})
      seenRef.current.add(notification.id)
    })
  }, [queryClient, response])
}

export type { NotificationListResponse }
