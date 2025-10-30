import type { JSX } from 'react'
import { useEffect, useMemo } from 'react'

import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'

import { sessionQueryOptions } from '@/api/auth'
import { dashboardRoute } from '@/routes/router'
import { allowedViewsForRole } from '@/routes/role-menu'
import DashboardViewSwitch from '@/routes/app/dashboard-view-switch'

export default function DashboardRoleView(): JSX.Element {
  const initialSession = dashboardRoute.useLoaderData()
  const { data: session = initialSession } = useQuery({
    ...sessionQueryOptions(),
    initialData: initialSession,
    enabled: false,
  })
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
