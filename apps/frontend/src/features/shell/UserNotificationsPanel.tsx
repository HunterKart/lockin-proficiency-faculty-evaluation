import type { JSX } from 'react'

import type { NotificationListResponse } from '@/api/notifications'
import NotificationsPanel from '@/features/shell/NotificationsPanel'

type UserNotificationsPanelProps = {
  response?: NotificationListResponse
  isLoading?: boolean
  isError?: boolean
  acknowledge: (id: number) => void
  acknowledging?: boolean
  acknowledgeFailed?: boolean
}

export default function UserNotificationsPanel(props: UserNotificationsPanelProps): JSX.Element {
  return <NotificationsPanel {...props} />
}
