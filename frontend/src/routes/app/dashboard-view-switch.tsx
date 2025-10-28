import type { JSX } from 'react'
import { useRouterState } from '@tanstack/react-router'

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
    return (
      <div className="rounded-xl border border-border bg-background p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-foreground">Profile</h2>
        <p className="mt-2 text-sm text-muted-foreground">Manage your account details here.</p>
      </div>
    )
  }

  if (view === 'notifications') {
    return (
      <div className="rounded-xl border border-border bg-background p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-foreground">Notifications</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Your latest alerts and updates will appear here.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-dashed border-muted-foreground/40 bg-muted/30 p-6 text-sm text-muted-foreground">
      <p>
        View <span className="font-medium">{view}</span> placeholder.
      </p>
    </div>
  )
}
