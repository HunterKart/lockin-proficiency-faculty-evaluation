import type { JSX } from 'react'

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
  const location = useRouterState({ select: (s) => s.location })

  return (
    <section className="space-y-4 rounded-3xl border border-border bg-background p-6 shadow-sm">
      {(() => {
        const search = searchToObject(location.search)
        if (typeof search.notice !== 'undefined' && String(search.notice) === 'invalid_view') {
          return <UnauthorizedNotice />
        }
        return null
      })()}
      <DashboardViewSwitch role={session.role} />
    </section>
  )
}
