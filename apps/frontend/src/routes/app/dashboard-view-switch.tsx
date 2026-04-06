import { Suspense, lazy, type JSX } from 'react'
import { useNavigate, useRouterState } from '@tanstack/react-router'

import type { RoleName } from '@/api/auth'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import {
  canAccessEvaluationView,
  hasEvaluationView,
  renderEvaluationView,
} from '@/features/evaluations'

const ManageProfile = lazy(() => import('@/features/profile/ManageProfile'))
const ContactView = lazy(() => import('@/features/shell/ContactView'))
const DepartmentHeadEvaluationResultsDashboard = lazy(
  () => import('@/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard'),
)
const DepartmentHeadAISuggestionsPage = lazy(
  () => import('@/features/evaluations/department-head/DepartmentHeadAISuggestionsPage'),
)
const DepartmentHeadEvaluationInsightsPage = lazy(
  () => import('@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'),
)
const DepartmentHeadFacultyDirectoryPage = lazy(
  () => import('@/features/evaluations/department-head/DepartmentHeadFacultyDirectoryPage'),
)
const FacultyEvaluationResultsDashboard = lazy(
  () => import('@/features/evaluations/faculty/FacultyEvaluationResultsDashboard'),
)
const FacultyEvaluationInsightsPage = lazy(
  () => import('@/features/evaluations/faculty/FacultyEvaluationInsightsPage'),
)
const FacultyAISuggestionsPage = lazy(
  () => import('@/features/evaluations/faculty/FacultyAISuggestionsPage'),
)
const UniversityAdminEvaluationResultsDashboard = lazy(
  () => import('@/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard'),
)
const UniversityAdminEvaluationInsightsPage = lazy(
  () => import('@/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage'),
)
const UniversityAdminReportCenterPage = lazy(
  () => import('@/features/evaluations/university-admin/UniversityAdminReportCenterPage'),
)
const FacultyDirectoryPage = lazy(
  () => import('@/features/evaluations/shared/FacultyDirectoryPage'),
)
const RequestsWorkbench = lazy(
  () => import('@/features/super-admin/registration/requests-workbench'),
)
const SuperAdminDashboard = lazy(() => import('@/features/super-admin/SuperAdminDashboard'))
const UniversityDirectoryPage = lazy(() => import('@/features/super-admin/UniversityDirectoryPage'))
const RegistrationManagementView = lazy(
  () => import('@/features/university-admin/registration/access-codes/RegistrationManagementView'),
)
const UniversitySetupView = lazy(() => import('@/features/university-setup/UniversitySetupView'))
const StudentDashboard = lazy(() => import('@/features/evaluations/student/StudentDashboard'))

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

function renderDashboardViewFallback(label: string): JSX.Element {
  return <div className="px-4 py-10 text-sm text-muted-foreground">Loading {label}…</div>
}

function toFallbackTitle(view: string): string {
  return view
    .split('_')
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ')
}

export default function DashboardViewSwitch({ role }: DashboardViewSwitchProps): JSX.Element {
  const navigate = useNavigate()
  const location = useRouterState({ select: (s) => s.location })
  const search = searchToObject(location.search) as { view?: unknown }
  const view = (
    typeof search.view === 'string' && search.view.length > 0 ? search.view : 'home'
  ).toString()

  const handleSuperAdminNavigateView = (nextView: 'home' | 'university_directory') => {
    const nextSearch = { ...searchToObject(location.search), view: nextView }
    navigate({
      to: location.pathname,
      search: nextSearch,
    }).catch(() => {})
  }

  if (view === 'home') {
    if (role === 'student') {
      return (
        <Suspense fallback={renderDashboardViewFallback('student dashboard')}>
          <StudentDashboard />
        </Suspense>
      )
    }

    if (role === 'university_admin') {
      return (
        <Suspense fallback={renderDashboardViewFallback('evaluation results')}>
          <UniversityAdminEvaluationResultsDashboard />
        </Suspense>
      )
    }

    if (role === 'department_head') {
      return (
        <Suspense fallback={renderDashboardViewFallback('evaluation results')}>
          <DepartmentHeadEvaluationResultsDashboard />
        </Suspense>
      )
    }

    if (role === 'faculty') {
      return (
        <Suspense fallback={renderDashboardViewFallback('evaluation results')}>
          <FacultyEvaluationResultsDashboard />
        </Suspense>
      )
    }

    if (role === 'super_admin') {
      return (
        <Suspense fallback={renderDashboardViewFallback('platform dashboard')}>
          <SuperAdminDashboard />
        </Suspense>
      )
    }

    return (
      <div className="space-y-2">
        <h2 className="text-xl font-semibold text-foreground">Overview</h2>
        <p className="mt-2 text-sm text-muted-foreground">Welcome to your dashboard.</p>
      </div>
    )
  }

  if (view === 'profile') {
    return (
      <Suspense fallback={renderDashboardViewFallback('profile')}>
        <ManageProfile />
      </Suspense>
    )
  }

  if (view === 'university_registration_requests') {
    if (role !== 'super_admin') {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          You do not have access to the Platform Admin registration workbench.
        </div>
      )
    }
    return (
      <Suspense fallback={renderDashboardViewFallback('university registration')}>
        <RequestsWorkbench onNavigateView={handleSuperAdminNavigateView} />
      </Suspense>
    )
  }

  if (view === 'university_directory') {
    if (role !== 'super_admin') {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          You do not have access to the University Directory.
        </div>
      )
    }
    return (
      <Suspense fallback={renderDashboardViewFallback('university directory')}>
        <UniversityDirectoryPage />
      </Suspense>
    )
  }

  if (view === 'contact') {
    return (
      <Suspense fallback={renderDashboardViewFallback('contact view')}>
        <ContactView />
      </Suspense>
    )
  }

  if (view === 'registration_management' || view === 'access_codes') {
    if (role !== 'university_admin') {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          You do not have access to Access Code Management.
        </div>
      )
    }
    return (
      <Suspense fallback={renderDashboardViewFallback('registration management')}>
        <RegistrationManagementView />
      </Suspense>
    )
  }

  if (view === 'university_setup' || view.startsWith('university_setup_')) {
    if (role !== 'university_admin') {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          You do not have access to University Setup.
        </div>
      )
    }

    return (
      <Suspense fallback={renderDashboardViewFallback('university setup')}>
        <UniversitySetupView />
      </Suspense>
    )
  }

  if (view === 'ai_suggestions' && role === 'faculty') {
    return (
      <Suspense fallback={renderDashboardViewFallback('AI suggestions')}>
        <FacultyAISuggestionsPage />
      </Suspense>
    )
  }

  if (view === 'evaluation_insights' && role === 'faculty') {
    return (
      <Suspense fallback={renderDashboardViewFallback('evaluation insights')}>
        <FacultyEvaluationInsightsPage />
      </Suspense>
    )
  }

  if (view === 'faculty_directory' && role === 'department_head') {
    return (
      <Suspense fallback={renderDashboardViewFallback('faculty directory')}>
        <DepartmentHeadFacultyDirectoryPage />
      </Suspense>
    )
  }

  if (view === 'ai_suggestions' && role === 'department_head') {
    return (
      <Suspense fallback={renderDashboardViewFallback('AI suggestions')}>
        <DepartmentHeadAISuggestionsPage />
      </Suspense>
    )
  }

  if (view === 'evaluation_insights' && role === 'department_head') {
    return (
      <Suspense fallback={renderDashboardViewFallback('evaluation insights')}>
        <DepartmentHeadEvaluationInsightsPage />
      </Suspense>
    )
  }

  if (view === 'evaluation_insights' && role === 'university_admin') {
    return (
      <Suspense fallback={renderDashboardViewFallback('evaluation insights')}>
        <UniversityAdminEvaluationInsightsPage />
      </Suspense>
    )
  }

  if (view === 'faculty_directory' && role === 'university_admin') {
    return (
      <Suspense fallback={renderDashboardViewFallback('faculty directory')}>
        <FacultyDirectoryPage />
      </Suspense>
    )
  }

  if (
    view === 'reports_center' &&
    (role === 'university_admin' || role === 'department_head' || role === 'faculty')
  ) {
    return (
      <Suspense fallback={renderDashboardViewFallback('reports center')}>
        <UniversityAdminReportCenterPage role={role} />
      </Suspense>
    )
  }

  if (hasEvaluationView(view)) {
    if (!canAccessEvaluationView(view, role)) {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          You do not have access to Evaluation Assignments.
        </div>
      )
    }
    return renderEvaluationView(view, role)
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Dashboard"
        title={toFallbackTitle(view)}
        description="This workspace is available in navigation and follows the current routing and permissions."
      />
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
        <p className="text-sm leading-6 text-muted-foreground">
          View <span className="font-medium text-foreground">{view}</span> is currently rendered as
          a placeholder shell.
        </p>
      </div>
    </section>
  )
}
