import type { RouterHistory } from '@tanstack/history'
import type { QueryClient } from '@tanstack/react-query'
import { redirect, Route, Router, createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { lazy } from 'react'

import AppShell from '@/App'
import { sessionQueryOptions, type SessionResponse, UnauthorizedError } from '@/api/auth'
import { canAccessEvaluationView, hasEvaluationView } from '@/features/evaluations'
import { getManualSignupDraft } from '@/lib/manual-signup/draft'
import { getManualSignupDraftGuardNotice } from '@/lib/manual-signup/flow-state'
import { markProtectedRedirectSessionFailure } from '@/lib/auth-cache'
import {
  getRouteSessionSnapshot,
  isFreshRouteSessionSnapshot,
  ROUTE_SESSION_STALE_TIME_MS,
} from '@/lib/route-session-cache'
import { publicPaths } from '@/routes/paths'
import {
  normalizeDashboardSearchForView,
  pruneViewLocalSearch,
  searchToObject,
  type DashboardSearch,
  validateDashboardSearch,
} from '@/routes/dashboard-search'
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

type ProtectedRouteContext = {
  session: SessionResponse
}

type RoleRouteSegment = (typeof ROLE_ROUTE_SEGMENTS)[keyof typeof ROLE_ROUTE_SEGMENTS]
const roleSegments = Object.values(ROLE_ROUTE_SEGMENTS) as RoleRouteSegment[]

const isRoleRouteSegment = (value: string): value is RoleRouteSegment =>
  roleSegments.includes(value as RoleRouteSegment)

const dashboardSearchEquals = (
  left: Record<string, unknown>,
  right: Record<string, unknown>,
): boolean => {
  const leftEntries = Object.entries(left)
    .filter(([, value]) => typeof value !== 'undefined')
    .sort(([a], [b]) => a.localeCompare(b))
  const rightEntries = Object.entries(right)
    .filter(([, value]) => typeof value !== 'undefined')
    .sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify(leftEntries) === JSON.stringify(rightEntries)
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

const ensureRouteSession = async (queryClient: QueryClient): Promise<SessionResponse> => {
  const snapshot = getRouteSessionSnapshot(queryClient)

  if (snapshot.promise) {
    return snapshot.promise
  }

  if (snapshot.session && isFreshRouteSessionSnapshot(snapshot.sessionAt)) {
    return snapshot.session
  }

  if (snapshot.unauthorizedError && isFreshRouteSessionSnapshot(snapshot.unauthorizedAt)) {
    throw snapshot.unauthorizedError
  }

  const promise = queryClient
    .fetchQuery({
      ...sessionQueryOptions(),
      staleTime: ROUTE_SESSION_STALE_TIME_MS,
      gcTime: ROUTE_SESSION_STALE_TIME_MS,
    })
    .then((session) => {
      queryClient.setQueryData(sessionQueryOptions().queryKey, session)
      snapshot.session = session
      snapshot.sessionAt = Date.now()
      snapshot.unauthorizedError = null
      snapshot.unauthorizedAt = 0
      return session
    })
    .catch((error: unknown) => {
      snapshot.session = null
      snapshot.sessionAt = 0
      if (error instanceof UnauthorizedError) {
        snapshot.unauthorizedError = error
        snapshot.unauthorizedAt = Date.now()
      } else {
        snapshot.unauthorizedError = null
        snapshot.unauthorizedAt = 0
      }
      throw error
    })
    .finally(() => {
      snapshot.promise = null
    })

  snapshot.promise = promise
  return promise
}

// New canonical structure: /$role/dashboard
const roleRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '$role',
  component: () => <Outlet />,
  gcTime: 0,
  beforeLoad: async ({ params, context, location }) => {
    try {
      const queryClient = requireQueryClient(context)
      const session = await ensureRouteSession(queryClient)
      const expectedSegment = ROLE_ROUTE_SEGMENTS[session.role]
      if (!isRoleRouteSegment(expectedSegment)) {
        throw redirect({ to: '/', replace: true })
      }
      if (params.role !== expectedSegment) {
        throw redirect({ to: dashboardRoute.to, params: { role: expectedSegment }, replace: true })
      }
      return { session } satisfies ProtectedRouteContext
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        markProtectedRedirectSessionFailure()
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
      const session = context.session
      const allowedViews = new Set(allowedViewsForRole(session.role))
      const rawSearch = searchToObject(location.search)
      const currentSearch = validateDashboardSearch(rawSearch)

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

      const normalizedSearch = normalizeDashboardSearchForView(currentSearch, view)
      if (!dashboardSearchEquals(rawSearch, normalizedSearch)) {
        throw redirect({
          to: dashboardRoute.to,
          params: { role: params.role },
          search: normalizedSearch,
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
        markProtectedRedirectSessionFailure()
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
  loader: ({ context }) => context.session,
})

// Backward compatibility: redirect old paths to the new structure
const legacyDashboardRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/dashboard',
  component: () => null,
  beforeLoad: async ({ context, location }) => {
    try {
      const queryClient = requireQueryClient(context)
      const session = await ensureRouteSession(queryClient)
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
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        markProtectedRedirectSessionFailure()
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
})

const legacyDashboardRoleRoute = new Route({
  getParentRoute: () => legacyDashboardRoute,
  path: '$role',
  component: () => null,
  beforeLoad: async ({ context, location }) => {
    try {
      const queryClient = requireQueryClient(context)
      const session = await ensureRouteSession(queryClient)
      const seg = ROLE_ROUTE_SEGMENTS[session.role]
      throw redirect({ to: dashboardRoute.to, params: { role: seg }, replace: true })
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        markProtectedRedirectSessionFailure()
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
