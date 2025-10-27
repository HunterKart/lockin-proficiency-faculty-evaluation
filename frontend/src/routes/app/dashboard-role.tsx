import type { JSX } from 'react'

import { useQuery } from '@tanstack/react-query'

import { sessionQueryOptions } from '@/api/auth'
import { dashboardRoute } from '@/routes/router'

const ROLE_LABELS = {
  student: 'Student Dashboard',
  faculty: 'Faculty Dashboard',
  department_head: 'Department Head Dashboard',
  university_admin: 'University Admin Dashboard',
  super_admin: 'Super Admin Dashboard',
} as const

export default function DashboardRoleView(): JSX.Element {
  const initialSession = dashboardRoute.useLoaderData()
  const { data: session = initialSession } = useQuery({
    ...sessionQueryOptions(),
    initialData: initialSession,
    enabled: false,
  })
  const title = ROLE_LABELS[session.role]

  return (
    <section className="space-y-4 rounded-3xl border border-border bg-background p-6 shadow-sm">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This area is reserved for authenticated users. Placeholder content appears until the
          dashboard experience is built for the <code>{session.role}</code> role. You are routed
          here because your primary role maps to{' '}
          <span className="font-medium">{session.redirectPath}</span>.
        </p>
      </header>
      <div className="rounded-lg border border-dashed border-muted-foreground/40 bg-muted/30 px-4 py-6 text-sm text-muted-foreground">
        <p>
          The authenticated layout and API session guard ensure that navigating directly to a role
          path is gated. Once dashboards are implemented, replace this placeholder with the actual
          feature modules.
        </p>
      </div>
    </section>
  )
}
