import { useEffect, useRef, type JSX } from 'react'

import { useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'

import type { SessionResponse } from '@/api/auth'
import { sessionQueryOptions } from '@/api/auth'
import DashboardViewSwitch from '@/routes/app/dashboard-view-switch'
import UnauthorizedNotice from '@/features/shell/UnauthorizedNotice'

function searchToObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  return search as Record<string, unknown>
}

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
  const search = searchToObject(location.search)
  const viewKey = typeof search.view === 'string' && search.view.length > 0 ? search.view : 'home'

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
