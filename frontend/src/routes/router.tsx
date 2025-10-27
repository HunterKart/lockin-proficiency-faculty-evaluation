import type { RouterHistory } from '@tanstack/history'
import type { QueryClient } from '@tanstack/react-query'
import { redirect, Route, Router, createRootRouteWithContext } from '@tanstack/react-router'
import { lazy } from 'react'

import AppShell from '@/App'
import { ensureSession, sessionQueryOptions, UnauthorizedError } from '@/api/auth'
import { publicPaths } from '@/routes/paths'
import { ROLE_ROUTE_SEGMENTS } from '@/routes/role-route-map'

const AboutRoute = lazy(() => import('./public/about'))
const ContactRoute = lazy(() => import('./public/contact'))
const ForgotPasswordRoute = lazy(() => import('./public/forgot-password'))
const LoginRoute = lazy(() => import('./public/login'))
const PublicHomeRoute = lazy(() => import('./public/home'))
const ResetPasswordRoute = lazy(() => import('./public/reset-password'))
const RegisterUniversityRoute = lazy(() => import('./public/signup/register-university'))
const SignUpRoute = lazy(() => import('./public/signup'))
const SignUpUniversityRoute = lazy(() => import('./public/signup/university'))
const UniversityMissingRoute = lazy(() => import('./public/signup/university-missing'))
const UniversityRegisterRoute = lazy(() => import('./public/signup/university-register'))
const DashboardLayout = lazy(() => import('./app/dashboard-layout'))
const DashboardRoleView = lazy(() => import('./app/dashboard-role'))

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
