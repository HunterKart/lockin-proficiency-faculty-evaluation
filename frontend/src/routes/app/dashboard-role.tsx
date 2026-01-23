import type { JSX } from 'react'
import { useEffect } from 'react'

import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'

import type { SessionResponse } from '@/api/auth'
import { sessionQueryOptions } from '@/api/auth'
import DashboardViewSwitch from '@/routes/app/dashboard-view-switch'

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
  const navigate = useNavigate()

  useEffect(() => {
    const search = searchToObject(location.search)
    if (typeof search.notice !== 'undefined' && String(search.notice) === 'invalid_view') {
      const nextSearch: Record<string, unknown> = { ...search }
      delete (nextSearch as { notice?: unknown }).notice
      void navigate({
        to: location.pathname,
        search: nextSearch,
        replace: true,
      } as { to: string; search: Record<string, unknown>; replace: true })
    }
  }, [location.pathname, location.search, navigate])

  return (
    <section className="space-y-4 rounded-3xl border border-border bg-background p-6 shadow-sm">
      <DashboardViewSwitch role={session.role} />
    </section>
  )
}
