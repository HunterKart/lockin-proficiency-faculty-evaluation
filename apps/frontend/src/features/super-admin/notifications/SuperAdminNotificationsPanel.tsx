import type { JSX } from 'react'

import type { NotificationsResponse } from '@/api/admin/registration'
import NotificationsPanel from '@/features/shell/NotificationsPanel'

type SuperAdminNotificationsPanelProps = {
  response?: NotificationsResponse
  isLoading?: boolean
  acknowledge: (id: number) => void
  acknowledging?: boolean
}

export default function SuperAdminNotificationsPanel(
  props: SuperAdminNotificationsPanelProps,
): JSX.Element {
  return <NotificationsPanel {...props} />
}
