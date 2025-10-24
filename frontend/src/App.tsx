import { Outlet, useRouterState } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { sessionQueryOptions, UnauthorizedError, type SessionResponse } from '@/api/auth'

import PublicFooter from '@/components/layout/PublicFooter'
import PublicHeader from '@/components/layout/PublicHeader'
import TermsModal from '@/components/legal/TermsModal'

export default function AppShell() {
  const [termsOpen, setTermsOpen] = useState(false)
  const { location } = useRouterState()
  const sessionQuery = useQuery({
    ...sessionQueryOptions(),
    refetchOnMount: true,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })

  const authStatus: 'checking' | 'authenticated' | 'unauthenticated' =
    sessionQuery.status === 'success'
      ? 'authenticated'
      : sessionQuery.error instanceof UnauthorizedError
        ? 'unauthenticated'
        : 'checking'

  const outletContext = useMemo(
    () => ({
      authStatus,
      session: (sessionQuery.data ?? null) as SessionResponse | null,
      refreshSession: sessionQuery.refetch,
    }),
    [authStatus, sessionQuery.data, sessionQuery.refetch],
  )

  const authPrefixes = useMemo(() => ['/login', '/signup', '/forgot-password'], [])
  const isAuthRoute = authPrefixes.some((prefix) => location.pathname.startsWith(prefix))
  const isDashboardRoute = location.pathname.startsWith('/dashboard')
  const shouldGateDashboard = isDashboardRoute && authStatus === 'checking'

  const openTerms = () => setTermsOpen(true)

  return (
    <div className="flex min-h-screen flex-col bg-background font-sans text-foreground">
      {!isAuthRoute ? <PublicHeader /> : null}
      <main className={`flex-1 ${isAuthRoute ? 'bg-muted/20' : ''}`}>
        <div key={location.pathname} className="page-transition">
          {shouldGateDashboard ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              Checking your session…
            </div>
          ) : (
            <Outlet context={outletContext} />
          )}
        </div>
      </main>
      {!isAuthRoute ? <PublicFooter termsOpen={termsOpen} onOpenTerms={openTerms} /> : null}
      {!isAuthRoute ? <TermsModal open={termsOpen} onOpenChange={setTermsOpen} /> : null}
    </div>
  )
}
