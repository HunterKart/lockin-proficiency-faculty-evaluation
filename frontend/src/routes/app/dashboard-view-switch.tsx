import type { JSX } from 'react'
import { useRouterState } from '@tanstack/react-router'

import type { RoleName } from '@/api/auth'
import { hasEvaluationView, renderEvaluationView } from '@/features/evaluations'
import ManageProfile from '@/features/profile/ManageProfile'
import ContactView from '@/features/shell/ContactView'
import RequestsWorkbench from '@/features/super-admin/registration/requests-workbench'

type DashboardViewSwitchProps = {
  role: RoleName
}

export default function DashboardViewSwitch({ role }: DashboardViewSwitchProps): JSX.Element {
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

  if (view === 'university_registration_requests') {
    if (role !== 'super_admin') {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          You do not have access to the Super Admin registration workbench.
        </div>
      )
    }
    return <RequestsWorkbench />
  }

  if (view === 'contact') {
    return <ContactView />
  }

  if (hasEvaluationView(view)) {
    return renderEvaluationView(view)
  }

  return (
    <div className="rounded-xl border border-dashed border-muted-foreground/40 bg-muted/30 p-6 text-sm text-muted-foreground">
      <p>
        View <span className="font-medium">{view}</span> placeholder.
      </p>
    </div>
  )
}
