import type { JSX } from 'react'
import { useRouterState } from '@tanstack/react-router'

import type { RoleName } from '@/api/auth'
import {
  hasEvaluationView,
  renderEvaluationView,
  type EvaluationViewId,
} from '@/features/evaluations'
import ManageProfile from '@/features/profile/ManageProfile'
import ContactView from '@/features/shell/ContactView'
import RequestsWorkbench from '@/features/super-admin/registration/requests-workbench'
import { StudentDashboard } from '@/features/student-dashboard'
import RegistrationManagementView from '@/features/university-admin/registration/access-codes/RegistrationManagementView'

type DashboardViewSwitchProps = {
  role: RoleName
}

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

export default function DashboardViewSwitch({ role }: DashboardViewSwitchProps): JSX.Element {
  const location = useRouterState({ select: (s) => s.location })
  const search = searchToObject(location.search) as { view?: unknown }
  const view = (
    typeof search.view === 'string' && search.view.length > 0 ? search.view : 'home'
  ).toString()

  if (view === 'home') {
    if (role === 'student') {
      return <StudentDashboard />
    }
    return (
      <div className="space-y-2">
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

  if (view === 'registration_management' || view === 'access_codes') {
    if (role !== 'university_admin') {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          You do not have access to Access Code Management.
        </div>
      )
    }
    return <RegistrationManagementView />
  }

  if (hasEvaluationView(view)) {
    return renderEvaluationView(view as EvaluationViewId, role)
  }

  return (
    <div className="text-sm text-muted-foreground">
      <p>
        View <span className="font-medium">{view}</span> placeholder.
      </p>
    </div>
  )
}
