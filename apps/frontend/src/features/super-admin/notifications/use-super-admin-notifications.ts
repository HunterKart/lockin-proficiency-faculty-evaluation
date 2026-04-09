import { useEffect, useRef } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  acknowledgeAllSuperAdminNotifications,
  acknowledgeNotification,
  fetchSuperAdminNotifications,
  type NotificationsResponse,
} from '@/api/admin/registration'

const DEFAULT_POLL_INTERVAL = Number(import.meta.env.VITE_SUPER_ADMIN_NOTIFICATION_POLL ?? 15_000)

type UseSuperAdminNotificationsOptions = {
  enabled?: boolean
}

export function useSuperAdminNotifications(
  limit = 20,
  options?: UseSuperAdminNotificationsOptions,
) {
  return useQuery({
    queryKey: ['superAdminNotifications', { limit }],
    queryFn: () => fetchSuperAdminNotifications(limit),
    refetchInterval: DEFAULT_POLL_INTERVAL,
    staleTime: DEFAULT_POLL_INTERVAL / 2,
    enabled: options?.enabled ?? true,
  })
}

export function useAcknowledgeNotification() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) => acknowledgeNotification(id),
    onSuccess: () => {
      queryClient
        .invalidateQueries({ queryKey: ['superAdminNotifications'], exact: false })
        .catch(() => {})
    },
    onError: () => {
      toast.error('We could not mark the notification as read. Please try again.')
    },
  })
}

export function useAcknowledgeAllSuperAdminNotifications() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: acknowledgeAllSuperAdminNotifications,
    onSuccess: () => {
      queryClient
        .invalidateQueries({ queryKey: ['superAdminNotifications'], exact: false })
        .catch(() => {})
    },
    onError: () => {
      toast.error('We could not mark all notifications as read. Please try again.')
    },
  })
}

export function useSuperAdminNotificationToasts(response: NotificationsResponse | undefined) {
  const seenRef = useRef<Set<number>>(new Set())

  useEffect(() => {
    if (!response?.items) return

    response.items.forEach((notification) => {
      if (notification.status !== 'unread') return
      if (seenRef.current.has(notification.id)) return

      toast.info(notification.content)
      seenRef.current.add(notification.id)
    })
  }, [response])
}
