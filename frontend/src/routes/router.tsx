import type { RouterHistory } from '@tanstack/history'
import type { QueryClient } from '@tanstack/react-query'
import { redirect, Route, Router, createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { lazy } from 'react'

import AppShell from '@/App'
import { ensureSession, sessionQueryOptions, UnauthorizedError } from '@/api/auth'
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

const roleSegments = Object.values(ROLE_ROUTE_SEGMENTS) as RoleRouteSegment[]

const isRoleRouteSegment = (value: string): value is RoleRouteSegment =>
  roleSegments.includes(value as RoleRouteSegment)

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
  delete cleaned.templateMode
  delete cleaned.templateId
  delete cleaned.templateStatus
  delete cleaned.templateSearch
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
  beforeLoad: async ({ context, location, params }) => {
    try {
      const queryClient = requireQueryClient(context)
      const session = await ensureSession(queryClient)
      const allowedViews = new Set(allowedViewsForRole(session.role))

      const currentSearch: Record<string, unknown> = (() => {
        const raw = location.search
        if (!raw) return {}
        if (typeof raw === 'string') {
          const params = new URLSearchParams(raw.startsWith('?') ? raw : `?${raw}`)
          return Object.fromEntries(params.entries())
        }
        if (raw instanceof URLSearchParams) {
          return Object.fromEntries(raw.entries())
        }
        return raw as Record<string, unknown>
      })()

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
