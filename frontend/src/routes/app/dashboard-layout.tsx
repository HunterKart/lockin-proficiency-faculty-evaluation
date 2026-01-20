import type { JSX } from 'react'

import AppShellLayout from '@/components/layout/AppShellLayout'
import { dashboardRoute } from '@/routes/router'
import DashboardRoleView from '@/routes/app/dashboard-role'

export default function DashboardLayout(): JSX.Element {
  const session = dashboardRoute.useLoaderData()

  return (
    <AppShellLayout session={session}>
      <DashboardRoleView initialSession={session} />
    </AppShellLayout>
  )
}
