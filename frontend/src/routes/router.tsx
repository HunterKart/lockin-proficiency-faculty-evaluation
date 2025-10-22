import AppShell from '@/App'
import { Route, RootRoute, Router } from '@tanstack/react-router'

import AboutRoute from './public/about'
import ContactRoute from './public/contact'
import PublicHomeRoute from './public/home'

const rootRoute = new RootRoute({
  component: AppShell,
})

const homeRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/',
  component: PublicHomeRoute,
})

const aboutRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/about',
  component: AboutRoute,
})

const contactRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/contact',
  component: ContactRoute,
})

const routeTree = rootRoute.addChildren([homeRoute, aboutRoute, contactRoute])

export const router = new Router({
  routeTree,
  defaultPreload: 'intent',
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
