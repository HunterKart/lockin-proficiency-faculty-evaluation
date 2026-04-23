import { Suspense, type JSX } from 'react'
import { useRouterState } from '@tanstack/react-router'

import type { RoleName } from '@/api/auth'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import {
  canAccessEvaluationView,
  getEvaluationViewTitle,
  hasEvaluationView,
  renderEvaluationView,
} from '@/features/evaluations'
import StudentDashboard from '@/features/evaluations/student/StudentDashboard'
import { getDashboardView } from '@/routes/dashboard-search'
import { lazyRoute } from '@/routes/lazy-route'

const ManageProfile = lazyRoute(() => import('@/features/profile/ManageProfile'))
const ContactView = lazyRoute(() => import('@/features/shell/ContactView'))
const DepartmentHeadEvaluationResultsDashboard = lazyRoute(
  () => import('@/features/evaluations/department-head/DepartmentHeadEvaluationResultsDashboard'),
)
const DepartmentHeadAISuggestionsPage = lazyRoute(
  () => import('@/features/evaluations/department-head/DepartmentHeadAISuggestionsPage'),
)
const DepartmentHeadEvaluationInsightsPage = lazyRoute(
  () => import('@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'),
)
const DepartmentHeadFacultyDirectoryPage = lazyRoute(
  () => import('@/features/evaluations/department-head/DepartmentHeadFacultyDirectoryPage'),
)
const FacultyEvaluationResultsDashboard = lazyRoute(
  () => import('@/features/evaluations/faculty/FacultyEvaluationResultsDashboard'),
)
const FacultyEvaluationInsightsPage = lazyRoute(
  () => import('@/features/evaluations/faculty/FacultyEvaluationInsightsPage'),
)
const FacultyAISuggestionsPage = lazyRoute(
  () => import('@/features/evaluations/faculty/FacultyAISuggestionsPage'),
)
const UniversityAdminEvaluationResultsDashboard = lazyRoute(
  () => import('@/features/evaluations/university-admin/UniversityAdminEvaluationResultsDashboard'),
)
const UniversityAdminEvaluationInsightsPage = lazyRoute(
  () => import('@/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage'),
)
const UniversityAdminReportCenterPage = lazyRoute(
  () => import('@/features/evaluations/university-admin/UniversityAdminReportCenterPage'),
)
const FacultyDirectoryPage = lazyRoute(
  () => import('@/features/evaluations/shared/FacultyDirectoryPage'),
)
const RequestsWorkbench = lazyRoute(
  () => import('@/features/super-admin/registration/requests-workbench'),
)
const SuperAdminDashboard = lazyRoute(() => import('@/features/super-admin/SuperAdminDashboard'))
const UniversityDirectoryPage = lazyRoute(
  () => import('@/features/super-admin/UniversityDirectoryPage'),
)
const RegistrationManagementView = lazyRoute(
  () => import('@/features/university-admin/registration/access-codes/RegistrationManagementView'),
)
const UniversitySetupView = lazyRoute(
  () => import('@/features/university-setup/UniversitySetupView'),
)

type DashboardViewSwitchProps = {
  role: RoleName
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
  const location = useRouterState({ select: (s) => s.location })
  const view = getDashboardView(location.search)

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

    if (role === 'platform_admin') {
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
    if (role !== 'platform_admin') {
      return (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          You do not have access to the Platform Admin registration workbench.
        </div>
      )
    }
    return (
      <Suspense fallback={renderDashboardViewFallback('university registration')}>
        <RequestsWorkbench />
      </Suspense>
    )
  }

  if (view === 'university_directory') {
    if (role !== 'platform_admin') {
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
          {`You do not have access to ${getEvaluationViewTitle(view)}.`}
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
