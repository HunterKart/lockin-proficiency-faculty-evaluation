import { Outlet, useRouterState } from '@tanstack/react-router'
import { useMemo, useState } from 'react'

import PublicFooter from '@/components/layout/PublicFooter'
import PublicHeader from '@/components/layout/PublicHeader'
import TermsModal from '@/components/legal/TermsModal'

export default function AppShell() {
  const [termsOpen, setTermsOpen] = useState(false)
  const { location } = useRouterState()

  const authPrefixes = useMemo(() => ['/login', '/signup', '/forgot-password'], [])
  const isAuthRoute = authPrefixes.some((prefix) => location.pathname.startsWith(prefix))

  const openTerms = () => setTermsOpen(true)

  return (
    <div className="flex min-h-screen flex-col bg-background font-sans text-foreground">
      {!isAuthRoute ? <PublicHeader /> : null}
      <main className={`flex-1 ${isAuthRoute ? 'bg-muted/20' : ''}`}>
        <div key={location.pathname} className="page-transition">
          <Outlet />
        </div>
      </main>
      {!isAuthRoute ? <PublicFooter termsOpen={termsOpen} onOpenTerms={openTerms} /> : null}
      {!isAuthRoute ? <TermsModal open={termsOpen} onOpenChange={setTermsOpen} /> : null}
    </div>
  )
}
