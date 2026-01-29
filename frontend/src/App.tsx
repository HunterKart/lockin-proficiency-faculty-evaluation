import { Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { sessionQueryOptions, UnauthorizedError } from '@/api/auth'

import PublicFooter from '@/components/layout/PublicFooter'
import PublicHeader from '@/components/layout/PublicHeader'
import TermsModal from '@/components/legal/TermsModal'
import { Toaster } from '@/components/ui/sonner'
import {
  clearAuthSessionCache,
  clearLogoutPending,
  isLogoutPending,
  resetAuthEnvironment,
} from '@/lib/auth-cache'
import { logger } from '@/lib/logger'
import { publicPaths } from '@/routes/paths'
import { ROLE_ROUTE_SEGMENTS } from '@/routes/role-route-map'
import { applyTheme, getLocalTheme } from '@/lib/theme'

export default function AppShell() {
  const SESSION_REFRESH_INTERVAL_MS = 5 * 60 * 1000
  const [termsOpen, setTermsOpen] = useState(false)
  const { location } = useRouterState()
  const navigate = useNavigate()
  const router = useRouter()
  const queryClient = useQueryClient()
  const sessionQuery = useQuery({
    ...sessionQueryOptions(),
    refetchOnMount: true,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
  const refreshSession = sessionQuery.refetch

  const authStatus: 'checking' | 'authenticated' | 'unauthenticated' =
    sessionQuery.status === 'success'
      ? 'authenticated'
      : sessionQuery.error instanceof UnauthorizedError
        ? 'unauthenticated'
        : 'checking'

  const authPrefixes = useMemo(
    () => ['/login', '/signup', '/forgot-password', '/reset-password'],
    [],
  )
  const isAuthRoute = authPrefixes.some((prefix) => location.pathname.startsWith(prefix))
  const transitionKey = useMemo(() => {
    const search = location.search
    let view: string | undefined

    if (typeof search === 'string' && search.length > 0) {
      const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
      view = params.get('view') ?? undefined
    } else if (search && typeof search === 'object') {
      const raw = (search as Record<string, unknown>).view
      view = typeof raw === 'string' && raw.length > 0 ? raw : undefined
    }

    return view ? `${location.pathname}?view=${view}` : location.pathname
  }, [location.pathname, location.search])
  const dashboardPrefixes = useMemo(
    () => ['/dashboard', ...Object.values(ROLE_ROUTE_SEGMENTS).map((seg) => `/${seg}/dashboard`)],
    [],
  )
  const isDashboardRoute = dashboardPrefixes.some((prefix) => location.pathname.startsWith(prefix))
  const shouldGateDashboard = isDashboardRoute && authStatus === 'checking'
  const landingRedirectRef = useRef(false)
  const logoutRedirectRef = useRef(false)
  const prevAuthStatusRef = useRef(authStatus)
  const lastSessionDataAtRef = useRef(0)

  useEffect(() => {
    const mode = getLocalTheme() ?? 'system'
    applyTheme(mode, false)
  }, [])

  useEffect(() => {
    const prevStatus = prevAuthStatusRef.current
    prevAuthStatusRef.current = authStatus

    if (authStatus !== 'authenticated' || !sessionQuery.data) {
      landingRedirectRef.current = false
      if (authStatus === 'unauthenticated') {
        lastSessionDataAtRef.current = 0
        clearLogoutPending()
      }
      return
    }

    if (isLogoutPending()) {
      lastSessionDataAtRef.current = sessionQuery.dataUpdatedAt ?? lastSessionDataAtRef.current
      return
    }

    const dataUpdatedAt = sessionQuery.dataUpdatedAt ?? 0
    if (dataUpdatedAt === 0 || dataUpdatedAt === lastSessionDataAtRef.current) {
      return
    }

    if (prevStatus === 'authenticated') {
      landingRedirectRef.current = false
      lastSessionDataAtRef.current = dataUpdatedAt
      return
    }

    const redirectPath = sessionQuery.data.redirectPath
    const onLandingRoute =
      location.pathname === publicPaths.home || location.pathname === publicPaths.login
    if (!onLandingRoute) {
      landingRedirectRef.current = false
      lastSessionDataAtRef.current = dataUpdatedAt
      return
    }
    if (landingRedirectRef.current) {
      lastSessionDataAtRef.current = dataUpdatedAt
      return
    }
    landingRedirectRef.current = true
    lastSessionDataAtRef.current = dataUpdatedAt
    void navigate({ to: redirectPath, replace: true })
  }, [authStatus, sessionQuery.data, sessionQuery.dataUpdatedAt, location.pathname, navigate])

  useEffect(() => {
    if (authStatus !== 'unauthenticated' || !isDashboardRoute) {
      logoutRedirectRef.current = false
      return
    }
    if (logoutRedirectRef.current) {
      return
    }
    logoutRedirectRef.current = true
    ;(async () => {
      try {
        await router.navigate({ to: publicPaths.login, replace: true })
      } catch (error) {
        logger.error('failed to navigate to login after logout', error)
      }
      router.clearCache()
      await clearAuthSessionCache(queryClient)
      await resetAuthEnvironment(queryClient)
    })()
  }, [authStatus, isDashboardRoute, location.pathname, navigate, queryClient, router])

  useEffect(() => {
    if (authStatus !== 'authenticated') {
      return
    }
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return
    }

    const triggerRefresh = () => {
      void refreshSession()
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerRefresh()
      }
    }

    const intervalId = window.setInterval(triggerRefresh, SESSION_REFRESH_INTERVAL_MS)
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', handleVisibility)

    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleVisibility)
    }
  }, [authStatus, refreshSession, SESSION_REFRESH_INTERVAL_MS])

  const openTerms = () => setTermsOpen(true)

  return (
    <div className="flex min-h-screen flex-col bg-background font-sans text-foreground">
      {!isAuthRoute && !isDashboardRoute ? <PublicHeader /> : null}
      <main className={`flex-1 ${isAuthRoute ? 'bg-muted/20' : ''}`}>
        <div
          key={isDashboardRoute ? undefined : transitionKey}
          className={isDashboardRoute ? '' : 'page-transition'}
        >
          {shouldGateDashboard ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              Checking your session…
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="px-4 py-10 text-center text-sm text-muted-foreground">Loading…</div>
              }
            >
              <Outlet />
            </Suspense>
          )}
        </div>
      </main>
      {!isAuthRoute && !isDashboardRoute ? (
        <PublicFooter termsOpen={termsOpen} onOpenTerms={openTerms} />
      ) : null}
      {!isAuthRoute && !isDashboardRoute ? (
        <TermsModal open={termsOpen} onOpenChange={setTermsOpen} />
      ) : null}
      <Toaster />
    </div>
  )
}
