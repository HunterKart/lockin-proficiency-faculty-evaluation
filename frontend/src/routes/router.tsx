import type { RouterHistory } from '@tanstack/history'
import type { QueryClient } from '@tanstack/react-query'
import { redirect, Route, Router, createRootRouteWithContext } from '@tanstack/react-router'

import AppShell from '@/App'
import { ensureSession, sessionQueryOptions, UnauthorizedError } from '@/api/auth'
import DashboardLayout from '@/routes/app/dashboard-layout'
import DashboardRoleView from '@/routes/app/dashboard-role'
import { publicPaths } from '@/routes/paths'
import { ROLE_ROUTE_SEGMENTS } from '@/routes/role-route-map'

import AboutRoute from './public/about'
import ContactRoute from './public/contact'
import ForgotPasswordRoute from './public/forgot-password'
import LoginRoute from './public/login'
import PublicHomeRoute from './public/home'
import ResetPasswordRoute from './public/reset-password'
import RegisterUniversityRoute from './public/signup/register-university'
import SignUpRoute from './public/signup'
import SignUpUniversityRoute from './public/signup/university'
import UniversityMissingRoute from './public/signup/university-missing'
import UniversityRegisterRoute from './public/signup/university-register'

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

const signUpUniversityRoute = new Route({
  getParentRoute: () => rootRoute,
  path: publicPaths.signupUniversity,
  component: SignUpUniversityRoute,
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

const dashboardRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/dashboard',
  component: DashboardLayout,
  gcTime: 0,
  beforeLoad: async ({ context, location }) => {
    try {
      const queryClient = requireQueryClient(context)
      const session = await ensureSession(queryClient)
      if (location.pathname === '/dashboard') {
        throw redirect({
          to: session.redirectPath,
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

const dashboardRoleRoute = new Route({
  getParentRoute: () => dashboardRoute,
  path: '$role',
  component: DashboardRoleView,
  gcTime: 0,
  beforeLoad: async ({ params, context }) => {
    const queryClient = requireQueryClient(context)
    const session = await queryClient.ensureQueryData(sessionQueryOptions())
    const expectedPath = session.redirectPath
    const expectedSegment = expectedPath.split('/').pop()

    if (!expectedSegment || !isRoleRouteSegment(expectedSegment)) {
      throw redirect({
        to: expectedPath,
        replace: true,
      })
    }

    if (params.role !== expectedSegment) {
      throw redirect({
        to: expectedPath,
        replace: true,
      })
    }
  },
})

const routeTree = rootRoute.addChildren([
  homeRoute,
  aboutRoute,
  contactRoute,
  signUpRoute,
  registerUniversityRoute,
  signUpUniversityRoute,
  universityMissingRoute,
  universityRegisterRoute,
  loginRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  dashboardRoute.addChildren([dashboardRoleRoute]),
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
