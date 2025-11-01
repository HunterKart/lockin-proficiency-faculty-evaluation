import type { JSX } from 'react'

import { Outlet } from '@tanstack/react-router'

import AppShellLayout from '@/components/layout/AppShellLayout'
import { dashboardRoute } from '@/routes/router'

export default function DashboardLayout(): JSX.Element {
  const session = dashboardRoute.useLoaderData()

  return (
    <AppShellLayout session={session}>
      <Outlet />
    </AppShellLayout>
  )
}
