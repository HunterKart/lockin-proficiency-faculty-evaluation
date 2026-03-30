import { apiClient } from '@/api/client'

export interface NotificationItem {
  id: number
  actionType: string
  content: string
  status: 'unread' | 'read' | 'archived'
  createdAt: string | null
}

export interface NotificationListResponse {
  unreadCount: number
  items: NotificationItem[]
}

export async function fetchNotifications(limit = 20): Promise<NotificationListResponse> {
  const response = await apiClient.get<NotificationListResponse>('/api/v1/notifications', {
    params: { limit },
  })
  return response.data
}

export async function acknowledgeNotification(id: number): Promise<void> {
  await apiClient.post(`/api/v1/notifications/${id}/acknowledge`)
}
