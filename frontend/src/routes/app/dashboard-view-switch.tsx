import type { JSX } from 'react'
import { useRouterState } from '@tanstack/react-router'
import ManageProfile from '@/features/profile/ManageProfile'
import ContactView from '@/features/shell/ContactView'

export default function DashboardViewSwitch(): JSX.Element {
  const location = useRouterState({ select: (s) => s.location })
  const search = location.search as unknown as { view?: string }
  const view = (search?.view ?? 'home').toString()

  if (view === 'home') {
    return (
      <div className="rounded-xl border border-border bg-background p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-foreground">Overview</h2>
        <p className="mt-2 text-sm text-muted-foreground">Welcome to your dashboard.</p>
      </div>
    )
  }

  if (view === 'profile') {
    return <ManageProfile />
  }

  if (view === 'contact') {
    return <ContactView />
  }

  return (
    <div className="rounded-xl border border-dashed border-muted-foreground/40 bg-muted/30 p-6 text-sm text-muted-foreground">
      <p>
        View <span className="font-medium">{view}</span> placeholder.
      </p>
    </div>
  )
}
