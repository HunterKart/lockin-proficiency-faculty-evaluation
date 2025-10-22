import { Outlet, useRouterState } from '@tanstack/react-router'
import { useState } from 'react'

import PublicFooter from '@/components/layout/PublicFooter'
import PublicHeader from '@/components/layout/PublicHeader'
import TermsModal from '@/components/legal/TermsModal'

export default function AppShell() {
  const [termsOpen, setTermsOpen] = useState(false)
  const { location } = useRouterState()

  const openTerms = () => setTermsOpen(true)

  return (
    <div className="flex min-h-screen flex-col bg-background font-sans text-foreground">
      <PublicHeader />
      <main className="flex-1">
        <div key={location.pathname} className="page-transition">
          <Outlet />
        </div>
      </main>
      <PublicFooter termsOpen={termsOpen} onOpenTerms={openTerms} />
      <TermsModal open={termsOpen} onOpenChange={setTermsOpen} />
    </div>
  )
}
