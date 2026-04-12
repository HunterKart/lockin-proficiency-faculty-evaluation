import type { RouterHistory } from '@tanstack/history'
import type { QueryClient } from '@tanstack/react-query'
import { redirect, Route, Router, createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { lazy } from 'react'

import AppShell from '@/App'
import { ensureSession, sessionQueryOptions, UnauthorizedError } from '@/api/auth'
import { canAccessEvaluationView, hasEvaluationView } from '@/features/evaluations'
import { getManualSignupDraft } from '@/lib/manual-signup/draft'
import { getManualSignupDraftGuardNotice } from '@/lib/manual-signup/flow-state'
import { publicPaths } from '@/routes/paths'
import { ROLE_ROUTE_SEGMENTS } from '@/routes/role-route-map'
import { allowedViewsForRole } from '@/routes/role-menu'

const AboutRoute = lazy(() => import('./public/about'))
const ContactRoute = lazy(() => import('./public/contact'))
const ForgotPasswordRoute = lazy(() => import('./public/forgot-password'))
const LoginRoute = lazy(() => import('./public/login'))
const PublicHomeRoute = lazy(() => import('./public/home'))
const ResetPasswordRoute = lazy(() => import('./public/reset-password'))
const RegisterUniversityRoute = lazy(() => import('./public/signup/register-university'))
const UniversityActivationRoute = lazy(() => import('./public/signup/university-activation'))
const UniversityAdminActivationRoute = lazy(
  () => import('./public/signup/university-admin-activation'),
)
const SignUpRoute = lazy(() => import('./public/signup'))
const VerifyInvitationRoute = lazy(() => import('./public/signup/verify-invitation'))
const SignupAccountDetailsRoute = lazy(() => import('./public/signup/account-details'))
const SignupSetPasswordRoute = lazy(() => import('./public/signup/set-password'))
const SignupEmailVerificationRoute = lazy(() => import('./public/signup/email-verification'))
const SignupSuccessRoute = lazy(() => import('./public/signup/success'))
const UniversityMissingRoute = lazy(() => import('./public/signup/university-missing'))
const UniversityRegisterRoute = lazy(() => import('./public/signup/university-register'))
const DashboardLayout = lazy(() => import('./app/dashboard-layout'))

export type RouterContext = {
  queryClient: QueryClient | null
}

type RoleRouteSegment = (typeof ROLE_ROUTE_SEGMENTS)[keyof typeof ROLE_ROUTE_SEGMENTS]
type DashboardSearch = Record<string, unknown> & {
  view?: string
  notice?: string
  importSessionId?: string
  registrationMode?: 'generate'
  manageSchoolYears?: 'open'
  assignmentStatus?: 'all' | 'scheduled' | 'active' | 'ended' | 'archived'
  assignmentRole?: 'all' | 'student' | 'department_head'
  assignmentSchoolYearId?: string
  assignmentTemplateId?: string
  assignmentSearch?: string
  assignmentPage?: string
  assignmentPageSize?: string
  analysisRunSearch?: string
  analysisRunSchoolYear?: string
  analysisRunSemester?: string
  analysisRunAssessmentPeriod?: 'midterm' | 'final'
  analysisRunStatus?: 'pending' | 'in_progress' | 'completed' | 'completed_partial' | 'failed'
  analysisRunPage?: string
  analysisRunPageSize?: string
  schoolYearStatus?: 'active' | 'inactive' | 'all'
  schoolYearSearch?: string
  schoolYearPage?: string
  schoolYearPageSize?: string
}

const roleSegments = Object.values(ROLE_ROUTE_SEGMENTS) as RoleRouteSegment[]

const isRoleRouteSegment = (value: string): value is RoleRouteSegment =>
  roleSegments.includes(value as RoleRouteSegment)

const searchToObject = (search: unknown): Record<string, unknown> => {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  if (typeof search === 'object') {
    return search as Record<string, unknown>
  }
  return {}
}

const parsePositiveIntegerSearch = (value: unknown): string | undefined => {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  if (!Number.isInteger(parsed) || parsed < 1) {
    return undefined
  }
  return String(parsed)
}

const validateDashboardSearch = (search: Record<string, unknown>): DashboardSearch => {
  const next: DashboardSearch = { ...search }
  const view = typeof next.view === 'string' && next.view.length > 0 ? next.view : undefined
  const notice = typeof next.notice === 'string' && next.notice.length > 0 ? next.notice : undefined
  const importSessionId = parsePositiveIntegerSearch(next.importSessionId)
  const registrationMode =
    typeof next.registrationMode === 'string' && next.registrationMode.length > 0
      ? next.registrationMode
      : undefined
  const manageSchoolYears = next.manageSchoolYears === 'open' ? 'open' : undefined
  const assignmentStatus =
    next.assignmentStatus === 'all' ||
    next.assignmentStatus === 'scheduled' ||
    next.assignmentStatus === 'active' ||
    next.assignmentStatus === 'ended' ||
    next.assignmentStatus === 'archived'
      ? next.assignmentStatus
      : undefined
  const assignmentRole =
    next.assignmentRole === 'all' ||
    next.assignmentRole === 'student' ||
    next.assignmentRole === 'department_head'
      ? next.assignmentRole
      : undefined
  const assignmentSchoolYearId = parsePositiveIntegerSearch(next.assignmentSchoolYearId)
  const assignmentTemplateId = parsePositiveIntegerSearch(next.assignmentTemplateId)
  const assignmentPage = parsePositiveIntegerSearch(next.assignmentPage)
  const assignmentPageSize = parsePositiveIntegerSearch(next.assignmentPageSize)
  const analysisRunPage = parsePositiveIntegerSearch(next.analysisRunPage)
  const analysisRunPageSize = parsePositiveIntegerSearch(next.analysisRunPageSize)
  const schoolYearStatus =
    next.schoolYearStatus === 'all' ||
    next.schoolYearStatus === 'active' ||
    next.schoolYearStatus === 'inactive'
      ? next.schoolYearStatus
      : undefined
  const schoolYearPage = parsePositiveIntegerSearch(next.schoolYearPage)
  const schoolYearPageSize = parsePositiveIntegerSearch(next.schoolYearPageSize)
  const assignmentSearch =
    typeof next.assignmentSearch === 'string' && next.assignmentSearch.trim().length > 0
      ? next.assignmentSearch.trim()
      : undefined
  const analysisRunSearch =
    typeof next.analysisRunSearch === 'string' && next.analysisRunSearch.trim().length > 0
      ? next.analysisRunSearch.trim()
      : undefined
  const analysisRunSchoolYear =
    typeof next.analysisRunSchoolYear === 'string' && next.analysisRunSchoolYear.trim().length > 0
      ? next.analysisRunSchoolYear.trim()
      : undefined
  const analysisRunSemester =
    typeof next.analysisRunSemester === 'string' && next.analysisRunSemester.trim().length > 0
      ? next.analysisRunSemester.trim()
      : undefined
  const analysisRunAssessmentPeriod =
    next.analysisRunAssessmentPeriod === 'midterm' || next.analysisRunAssessmentPeriod === 'final'
      ? next.analysisRunAssessmentPeriod
      : undefined
  const analysisRunStatus =
    next.analysisRunStatus === 'pending' ||
    next.analysisRunStatus === 'in_progress' ||
    next.analysisRunStatus === 'completed' ||
    next.analysisRunStatus === 'completed_partial' ||
    next.analysisRunStatus === 'failed'
      ? next.analysisRunStatus
      : undefined
  const schoolYearSearch =
    typeof next.schoolYearSearch === 'string' && next.schoolYearSearch.trim().length > 0
      ? next.schoolYearSearch.trim()
      : undefined

  if (view) {
    next.view = view
  } else {
    delete next.view
  }

  if (notice) {
    next.notice = notice
  } else {
    delete next.notice
  }

  if (importSessionId) {
    next.importSessionId = importSessionId
  } else {
    delete next.importSessionId
  }

  if (registrationMode === 'generate') {
    next.registrationMode = 'generate'
  } else {
    delete next.registrationMode
  }

  if (manageSchoolYears === 'open') {
    next.manageSchoolYears = 'open'
  } else {
    delete next.manageSchoolYears
  }

  if (assignmentStatus) {
    next.assignmentStatus = assignmentStatus
  } else {
    delete next.assignmentStatus
  }

  if (assignmentRole) {
    next.assignmentRole = assignmentRole
  } else {
    delete next.assignmentRole
  }

  if (assignmentSchoolYearId) {
    next.assignmentSchoolYearId = assignmentSchoolYearId
  } else {
    delete next.assignmentSchoolYearId
  }

  if (assignmentTemplateId) {
    next.assignmentTemplateId = assignmentTemplateId
  } else {
    delete next.assignmentTemplateId
  }

  if (assignmentSearch) {
    next.assignmentSearch = assignmentSearch
  } else {
    delete next.assignmentSearch
  }

  if (assignmentPage) {
    next.assignmentPage = assignmentPage
  } else {
    delete next.assignmentPage
  }

  if (assignmentPageSize) {
    next.assignmentPageSize = assignmentPageSize
  } else {
    delete next.assignmentPageSize
  }

  if (analysisRunSearch) {
    next.analysisRunSearch = analysisRunSearch
  } else {
    delete next.analysisRunSearch
  }

  if (analysisRunSchoolYear) {
    next.analysisRunSchoolYear = analysisRunSchoolYear
  } else {
    delete next.analysisRunSchoolYear
  }

  if (analysisRunSemester) {
    next.analysisRunSemester = analysisRunSemester
  } else {
    delete next.analysisRunSemester
  }

  if (analysisRunAssessmentPeriod) {
    next.analysisRunAssessmentPeriod = analysisRunAssessmentPeriod
  } else {
    delete next.analysisRunAssessmentPeriod
  }

  if (analysisRunStatus) {
    next.analysisRunStatus = analysisRunStatus
  } else {
    delete next.analysisRunStatus
  }

  if (analysisRunPage) {
    next.analysisRunPage = analysisRunPage
  } else {
    delete next.analysisRunPage
  }

  if (analysisRunPageSize) {
    next.analysisRunPageSize = analysisRunPageSize
  } else {
    delete next.analysisRunPageSize
  }

  if (schoolYearStatus) {
    next.schoolYearStatus = schoolYearStatus
  } else {
    delete next.schoolYearStatus
  }

  if (schoolYearSearch) {
    next.schoolYearSearch = schoolYearSearch
  } else {
    delete next.schoolYearSearch
  }

  if (schoolYearPage) {
    next.schoolYearPage = schoolYearPage
  } else {
    delete next.schoolYearPage
  }

  if (schoolYearPageSize) {
    next.schoolYearPageSize = schoolYearPageSize
  } else {
    delete next.schoolYearPageSize
  }

  return next
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: AppShell,
})

const homeRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.home,
  component: PublicHomeRoute,
})

const aboutRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.about,
  component: AboutRoute,
})

const contactRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.contact,
  component: ContactRoute,
})

const signUpRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signup,
  component: SignUpRoute,
})

const registerUniversityRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupRegisterUniversity,
  component: RegisterUniversityRoute,
})

const universityActivationRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupUniversityActivation,
  component: UniversityActivationRoute,
})

const universityAdminActivationRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupUniversityAdminActivation,
  component: UniversityAdminActivationRoute,
})

const verifyInvitationRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupVerifyInvitation,
  component: VerifyInvitationRoute,
})

const signupAccountDetailsRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupAccountDetails,
  component: SignupAccountDetailsRoute,
  beforeLoad: () => {
    const notice = getManualSignupDraftGuardNotice(getManualSignupDraft(), 'step1')
    if (notice) {
      throw redirect({
        to: publicPaths.signupVerifyInvitation,
        search: { notice },
        replace: true,
      })
    }
  },
})

const signupSetPasswordRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupSetPassword,
  component: SignupSetPasswordRoute,
  beforeLoad: () => {
    const notice = getManualSignupDraftGuardNotice(getManualSignupDraft(), 'step2')
    if (notice) {
      throw redirect({
        to: publicPaths.signupVerifyInvitation,
        search: { notice },
        replace: true,
      })
    }
  },
})

const signupEmailVerificationRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupEmailVerification,
  component: SignupEmailVerificationRoute,
})

const signupSuccessRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupSuccess,
  component: SignupSuccessRoute,
})

const universityMissingRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupUniversityMissing,
  component: UniversityMissingRoute,
})

const universityRegisterRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupUniversityRegister,
  component: UniversityRegisterRoute,
})

const loginRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.login,
  component: LoginRoute,
})

const forgotPasswordRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.forgotPassword,
  component: ForgotPasswordRoute,
})

const resetPasswordRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.resetPassword,
  component: ResetPasswordRoute,
})

const requireQueryClient = (context: RouterContext): QueryClient => {
  if (!context.queryClient) {
    throw new Error('Router query client has not been initialised')
  }
  return context.queryClient
}

const pruneViewLocalSearch = (search: Record<string, unknown>) => {
  const cleaned = { ...search }
  delete cleaned.importSessionId
  delete cleaned.templateMode
  delete cleaned.templateId
  delete cleaned.templateStatus
  delete cleaned.templateSearch
  delete cleaned.registrationMode
  delete cleaned.onboardingHistory
  delete cleaned.analysisRunSearch
  delete cleaned.analysisRunSchoolYear
  delete cleaned.analysisRunSemester
  delete cleaned.analysisRunAssessmentPeriod
  delete cleaned.analysisRunStatus
  delete cleaned.analysisRunPage
  delete cleaned.analysisRunPageSize
  return cleaned
}

// New canonical structure: /$role/dashboard
const roleRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '$role',
  component: () => <Outlet />,
  gcTime: 0,
  beforeLoad: async ({ params, context }) => {
    const queryClient = requireQueryClient(context)
    const session = await queryClient.ensureQueryData(sessionQueryOptions())
    const expectedSegment = ROLE_ROUTE_SEGMENTS[session.role]
    if (!isRoleRouteSegment(expectedSegment)) {
      throw redirect({ to: '/', replace: true })
    }
    if (params.role !== expectedSegment) {
      throw redirect({ to: dashboardRoute.to, params: { role: expectedSegment }, replace: true })
    }
  },
})

const dashboardRoute = new Route({
  getParentRoute: () => roleRoute,
  path: 'dashboard',
  component: DashboardLayout,
  gcTime: 0,
  validateSearch: (search): DashboardSearch =>
    validateDashboardSearch(search as Record<string, unknown>),
  beforeLoad: async ({ context, location, params }) => {
    try {
      const queryClient = requireQueryClient(context)
      const session = await ensureSession(queryClient)
      const allowedViews = new Set(allowedViewsForRole(session.role))
      const currentSearch = validateDashboardSearch(searchToObject(location.search))

      const view = typeof currentSearch.view === 'string' ? currentSearch.view : undefined
      if (!view) {
        const cleanedSearch = pruneViewLocalSearch(currentSearch)
        throw redirect({
          to: dashboardRoute.to,
          params: { role: params.role },
          search: { ...cleanedSearch, view: 'home' },
          replace: true,
        })
      }

      if (view === 'access_codes') {
        throw redirect({
          to: dashboardRoute.to,
          params: { role: params.role },
          search: { ...currentSearch, view: 'registration_management' },
          replace: true,
        })
      }

      if (view === 'university_setup') {
        const cleanedSearch = pruneViewLocalSearch(currentSearch)
        throw redirect({
          to: dashboardRoute.to,
          params: { role: params.role },
          search: { ...cleanedSearch, view: 'university_setup_overview' },
          replace: true,
        })
      }

      if (view !== 'registration_management' && currentSearch.registrationMode) {
        const cleanedSearch = { ...currentSearch }
        delete cleanedSearch.registrationMode
        throw redirect({
          to: dashboardRoute.to,
          params: { role: params.role },
          search: cleanedSearch,
          replace: true,
        })
      }

      if (hasEvaluationView(view) && !canAccessEvaluationView(view, session.role)) {
        const cleanedSearch = pruneViewLocalSearch(currentSearch)
        throw redirect({
          to: dashboardRoute.to,
          params: { role: params.role },
          search: { ...cleanedSearch, view: 'home', notice: 'invalid_view' },
          replace: true,
        })
      }

      if (!allowedViews.has(view)) {
        const cleanedSearch = pruneViewLocalSearch(currentSearch)
        throw redirect({
          to: dashboardRoute.to,
          params: { role: params.role },
          search: { ...cleanedSearch, view: 'home', notice: 'invalid_view' },
          replace: true,
        })
      }
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        throw redirect({
          to: publicPaths.login,
          search: {
            redirect: `${location.pathname}${location.search}`,
          },
          replace: true,
        })
      }
      throw error
    }
  },
  loader: ({ context }) => requireQueryClient(context).ensureQueryData(sessionQueryOptions()),
})

// Backward compatibility: redirect old paths to the new structure
const legacyDashboardRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/dashboard',
  component: () => null,
  beforeLoad: async ({ context, location }) => {
    const queryClient = requireQueryClient(context)
    const session = await queryClient.ensureQueryData(sessionQueryOptions())
    const seg = ROLE_ROUTE_SEGMENTS[session.role]
    if (location.pathname === '/dashboard') {
      const preservedSearch = location.search as Record<string, unknown>
      throw redirect({
        to: dashboardRoute.to,
        params: { role: seg },
        // preserve query string (e.g., email_change_token, view)
        search: preservedSearch,
        replace: true,
      })
    }
  },
})

const legacyDashboardRoleRoute = new Route({
  getParentRoute: () => legacyDashboardRoute,
  path: '$role',
  component: () => null,
  beforeLoad: async ({ context }) => {
    const queryClient = requireQueryClient(context)
    const session = await queryClient.ensureQueryData(sessionQueryOptions())
    const seg = ROLE_ROUTE_SEGMENTS[session.role]
    throw redirect({ to: dashboardRoute.to, params: { role: seg }, replace: true })
  },
})

const routeTree = rootRoute.addChildren([
  homeRoute,
  aboutRoute,
  contactRoute,
  signUpRoute,
  registerUniversityRoute,
  universityActivationRoute,
  universityAdminActivationRoute,
  verifyInvitationRoute,
  signupAccountDetailsRoute,
  signupSetPasswordRoute,
  signupEmailVerificationRoute,
  signupSuccessRoute,
  universityMissingRoute,
  universityRegisterRoute,
  loginRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  // Legacy redirects first so they catch old paths
  legacyDashboardRoute.addChildren([legacyDashboardRoleRoute]),
  // New canonical routes
  roleRoute.addChildren([dashboardRoute]),
])

export function createAppRouter(
  queryClient?: QueryClient,
  options?: {
    history?: RouterHistory
  },
) {
  return new Router({
    routeTree,
    defaultPreload: 'intent',
    context: { queryClient: queryClient ?? null },
    history: options?.history,
  })
}

export const router = createAppRouter()

export { dashboardRoute }

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
