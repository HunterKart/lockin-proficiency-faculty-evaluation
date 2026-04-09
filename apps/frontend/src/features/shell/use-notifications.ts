import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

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

export type { NotificationListResponse }
