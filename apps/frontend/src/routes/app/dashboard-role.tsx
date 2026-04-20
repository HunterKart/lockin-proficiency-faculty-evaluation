import { useEffect, useRef, type JSX } from 'react'

import { useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'

import type { SessionResponse } from '@/api/auth'
import { sessionQueryOptions } from '@/api/auth'
import DashboardViewSwitch from '@/routes/app/dashboard-view-switch'
import {
  getDashboardView,
  searchToObject,
  validateDashboardSearch,
} from '@/routes/dashboard-search'
import UnauthorizedNotice from '@/features/shell/UnauthorizedNotice'

type DashboardRoleViewProps = {
  initialSession: SessionResponse
}

export default function DashboardRoleView({ initialSession }: DashboardRoleViewProps): JSX.Element {
  const { data: session = initialSession } = useQuery({
    ...sessionQueryOptions(),
    initialData: initialSession,
    enabled: false,
  })
  const hasMountedRef = useRef(false)
  const location = useRouterState({ select: (s) => s.location })
  const search = validateDashboardSearch(searchToObject(location.search))
  const viewKey = getDashboardView(location.search)

  useEffect(() => {
    hasMountedRef.current = true
  }, [])

  return (
    <section className="space-y-4">
      {(() => {
        if (typeof search.notice !== 'undefined' && String(search.notice) === 'invalid_view') {
          return <UnauthorizedNotice />
        }
        return null
      })()}
      <div key={viewKey} className={hasMountedRef.current ? 'dashboard-nav-transition' : ''}>
        <DashboardViewSwitch role={session.role} />
      </div>
    </section>
  )
}
