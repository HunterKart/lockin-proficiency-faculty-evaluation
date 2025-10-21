import AppShell from '@/App'
import { Route, RootRoute, Router } from '@tanstack/react-router'

import HomeRoute from './home'

const rootRoute = new RootRoute({
  component: AppShell,
})

const indexRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomeRoute,
})

const routeTree = rootRoute.addChildren([indexRoute])

export const router = new Router({
  routeTree,
  defaultPreload: 'intent',
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
