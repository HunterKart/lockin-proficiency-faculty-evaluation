import type { JSX } from 'react'
import { useEffect, useMemo } from 'react'

import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'

import { sessionQueryOptions } from '@/api/auth'
import { dashboardRoute } from '@/routes/router'
import { allowedViewsForRole } from '@/routes/role-menu'
import DashboardViewSwitch from '@/routes/app/dashboard-view-switch'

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
  const roleLabelText = session.role
    .split('_')
    .map((s) => (s ? s[0].toUpperCase() + s.slice(1) : s))
    .join(' ')

  const navigate = useNavigate()
  const router = useRouter()
  const location = useRouterState({ select: (s) => s.location })
  const allowedViews = useMemo(() => new Set(allowedViewsForRole(session.role)), [session.role])
  useEffect(() => {
    const search = router.state.location.search as unknown as { view?: string }
    if (!search?.view) {
      void navigate({
        to: `${router.state.location.pathname}?view=home`,
        replace: true,
      } as { to: string; replace: true })
      return
    }
    const requested = String(search.view)
    if (!allowedViews.has(requested)) {
      void navigate({
        to: `${router.state.location.pathname}?view=home&notice=invalid_view`,
        replace: true,
      } as { to: string; replace: true })
    }
  }, [navigate, router, allowedViews])

  return (
    <section className="space-y-4 rounded-3xl border border-border bg-background p-6 shadow-sm">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Role: <span className="font-medium">{roleLabelText}</span>
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          This area is reserved for authenticated users. Placeholder content appears until the
          dashboard experience is built for the <code>{session.role}</code> role. You are routed
          here because your primary role maps to{' '}
          <span className="font-medium">{session.redirectPath}</span>.
        </p>
      </header>
      {(() => {
        const search = location.search as unknown as { notice?: string }
        if (search?.notice === 'invalid_view') {
          return (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              The requested view is not available for your role. Showing Home instead.
            </p>
          )
        }
        return null
      })()}
      <DashboardViewSwitch />
    </section>
  )
}
