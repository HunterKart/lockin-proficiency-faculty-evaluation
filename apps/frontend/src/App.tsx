import { Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { sessionQueryOptions, UnauthorizedError } from '@/api/auth'

import PublicFooter from '@/components/layout/PublicFooter'
import PublicHeader from '@/components/layout/PublicHeader'
import TermsModal from '@/components/legal/TermsModal'
import { Skeleton } from '@/components/ui/skeleton'
import { Toaster } from '@/components/ui/sonner'
import {
  clearAuthSessionCache,
  clearProtectedRedirectSessionFailure,
  clearRememberMeEnabled,
  clearLogoutPending,
  clearSessionObserved,
  hasProtectedRedirectSessionFailure,
  isRememberMeEnabled,
  isLogoutPending,
  isSessionLikelyActive,
  markSessionEndedNotice,
  markSessionObserved,
  resetAuthEnvironment,
} from '@/lib/auth-cache'
import { logger } from '@/lib/logger'
import { peekRecentRouteSession } from '@/lib/route-session-cache'
import { publicPaths } from '@/routes/paths'
import { ROLE_ROUTE_SEGMENTS } from '@/routes/role-route-map'
import { applyTheme, getLocalTheme } from '@/lib/theme'
import { toast } from 'sonner'

const SESSION_ENDED_MESSAGE = 'Your session has ended. Please sign in again.'

export default function AppShell() {
  const SESSION_REFRESH_INTERVAL_MS = 5 * 60 * 1000
  const DASHBOARD_PENDING_FALLBACK_DELAY_MS = 120
  const [termsOpen, setTermsOpen] = useState(false)
  const [dashboardPendingFallbackReady, setDashboardPendingFallbackReady] = useState(false)
  const [sessionLikelyActive, setSessionLikelyActive] = useState(() => isSessionLikelyActive())
  const redirectProbeSuppressionRef = useRef<{ key: string | null; value: boolean }>({
    key: null,
    value: false,
  })
  const routerState = useRouterState()
  const { location, resolvedLocation, status } = routerState
  const navigate = useNavigate()
  const router = useRouter()
  const queryClient = useQueryClient()
  const authPrefixes = useMemo(
    () => ['/login', '/signup', '/forgot-password', '/reset-password'],
    [],
  )
  const dashboardPrefixes = useMemo(
    () => ['/dashboard', ...Object.values(ROLE_ROUTE_SEGMENTS).map((seg) => `/${seg}/dashboard`)],
    [],
  )
  const isAuthLocation = authPrefixes.some((prefix) => location.pathname.startsWith(prefix))
  const isDashboardLocation = dashboardPrefixes.some((prefix) =>
    location.pathname.startsWith(prefix),
  )
  const hasRedirectSearchParam = useMemo(() => {
    const rawSearch = location.search as unknown
    if (rawSearch && typeof rawSearch === 'object') {
      return typeof (rawSearch as Record<string, unknown>).redirect === 'string'
    }
    const search = typeof rawSearch === 'string' ? rawSearch : String(rawSearch ?? '')
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return params.has('redirect')
  }, [location.search])
  const redirectProbeKey =
    isAuthLocation && hasRedirectSearchParam
      ? `${location.pathname}:${JSON.stringify(location.search)}`
      : null
  if (redirectProbeSuppressionRef.current.key !== redirectProbeKey) {
    const shouldSuppress = redirectProbeKey ? hasProtectedRedirectSessionFailure() : false
    redirectProbeSuppressionRef.current = {
      key: redirectProbeKey,
      value: shouldSuppress,
    }
    if (shouldSuppress) {
      clearProtectedRedirectSessionFailure()
    }
  }
  const suppressRedirectSessionProbe = redirectProbeSuppressionRef.current.value
  const shouldProbeSession = isAuthLocation || isDashboardLocation || sessionLikelyActive
  const sessionQuery = useQuery({
    ...sessionQueryOptions(),
    initialData: peekRecentRouteSession(queryClient),
    enabled: shouldProbeSession && !suppressRedirectSessionProbe,
    refetchOnMount: !suppressRedirectSessionProbe,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
  const refreshSession = sessionQuery.refetch
  const authStatus: 'checking' | 'authenticated' | 'unauthenticated' = !shouldProbeSession
    ? 'unauthenticated'
    : sessionQuery.status === 'success'
      ? 'authenticated'
      : sessionQuery.error instanceof UnauthorizedError
        ? 'unauthenticated'
        : 'checking'
  const resolvedPathname = resolvedLocation?.pathname ?? ''
  const resolvedIsAuthRoute = resolvedPathname
    ? authPrefixes.some((prefix) => resolvedPathname.startsWith(prefix))
    : false
  const resolvedIsDashboardRoute = resolvedPathname
    ? dashboardPrefixes.some((prefix) => resolvedPathname.startsWith(prefix))
    : false
  const resolvedIsPublicRoute =
    resolvedPathname.length > 0 && !resolvedIsAuthRoute && !resolvedIsDashboardRoute
  const isPublicToDashboardPending =
    status === 'pending' && isDashboardLocation && resolvedIsPublicRoute
  const shouldFreezePublicShell =
    isPublicToDashboardPending && !dashboardPendingFallbackReady && authStatus !== 'authenticated'
  const shellPathname =
    shouldFreezePublicShell && resolvedPathname.length > 0 ? resolvedPathname : location.pathname
  const shellSearch =
    shouldFreezePublicShell && resolvedLocation ? resolvedLocation.search : location.search
  const isAuthRoute = authPrefixes.some((prefix) => shellPathname.startsWith(prefix))
  const isDashboardRoute = dashboardPrefixes.some((prefix) => shellPathname.startsWith(prefix))
  const shouldGateHomeShell =
    authStatus === 'checking' &&
    location.pathname === publicPaths.home &&
    !isDashboardLocation &&
    sessionLikelyActive &&
    !sessionQuery.isError
  const shouldGateDashboard = isDashboardRoute && authStatus === 'checking'
  const shouldShowDashboardEntryPlaceholder =
    isPublicToDashboardPending && dashboardPendingFallbackReady
  const transitionKey = useMemo(() => {
    const search: unknown = shellSearch
    let view: string | undefined

    if (typeof search === 'string' && search.length > 0) {
      const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
      view = params.get('view') ?? undefined
    } else if (search && typeof search === 'object') {
      const raw = (search as Record<string, unknown>).view
      view = typeof raw === 'string' && raw.length > 0 ? raw : undefined
    }

    return view ? `${shellPathname}?view=${view}` : shellPathname
  }, [shellPathname, shellSearch])
  const landingRedirectRef = useRef(false)
  const logoutRedirectRef = useRef(false)
  const sessionEndedNoticeRef = useRef(false)
  const prevAuthStatusRef = useRef(authStatus)
  const lastSessionDataAtRef = useRef(0)

  useEffect(() => {
    const mode = getLocalTheme() ?? 'system'
    applyTheme(mode, false)
  }, [])

  useEffect(() => {
    if (!isPublicToDashboardPending) {
      setDashboardPendingFallbackReady(false)
      return
    }

    setDashboardPendingFallbackReady(false)
    const fallbackTimer = setTimeout(() => {
      setDashboardPendingFallbackReady(true)
    }, DASHBOARD_PENDING_FALLBACK_DELAY_MS)

    return () => {
      clearTimeout(fallbackTimer)
    }
  }, [isPublicToDashboardPending, DASHBOARD_PENDING_FALLBACK_DELAY_MS])

  useEffect(() => {
    if (authStatus === 'authenticated') {
      markSessionObserved()
      setSessionLikelyActive(true)
      sessionEndedNoticeRef.current = false
      return
    }

    if (authStatus === 'unauthenticated') {
      clearSessionObserved()
      setSessionLikelyActive(isRememberMeEnabled())
    }
  }, [authStatus])

  useEffect(() => {
    if (authStatus !== 'unauthenticated') {
      sessionEndedNoticeRef.current = false
      return
    }

    if (isLogoutPending()) {
      return
    }

    const rememberMeEnabled = isRememberMeEnabled()
    if (!rememberMeEnabled) {
      return
    }

    clearRememberMeEnabled()
    setSessionLikelyActive(false)
    const onHomeRoute = location.pathname === publicPaths.home
    const onDashboardRoute = isDashboardLocation
    if (!onHomeRoute && !onDashboardRoute) {
      return
    }

    if (sessionEndedNoticeRef.current) {
      return
    }

    sessionEndedNoticeRef.current = true
    markSessionEndedNotice()
    toast.error(SESSION_ENDED_MESSAGE)
    if (onHomeRoute) {
      void navigate({ to: publicPaths.login, replace: true })
    }
  }, [authStatus, isDashboardLocation, location.pathname, navigate])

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
    const redirectPath = sessionQuery.data.redirectPath
    const onLoginRoute = location.pathname === publicPaths.login
    if (onLoginRoute) {
      if (landingRedirectRef.current) {
        lastSessionDataAtRef.current = dataUpdatedAt
        return
      }
      landingRedirectRef.current = true
      lastSessionDataAtRef.current = dataUpdatedAt
      void navigate({ to: redirectPath, replace: true })
      return
    }

    if (dataUpdatedAt === 0 || dataUpdatedAt === lastSessionDataAtRef.current) {
      return
    }

    if (prevStatus === 'authenticated') {
      landingRedirectRef.current = false
      lastSessionDataAtRef.current = dataUpdatedAt
      return
    }

    const onHomeRoute = location.pathname === publicPaths.home
    if (!onHomeRoute) {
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
    if (authStatus !== 'unauthenticated' || !isDashboardLocation) {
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
  }, [authStatus, isDashboardLocation, location.pathname, queryClient, router])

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
      {!isAuthRoute && !isDashboardRoute && !shouldGateHomeShell ? (
        <PublicHeader
          authenticatedRedirectPath={
            authStatus === 'authenticated' ? (sessionQuery.data?.redirectPath ?? null) : null
          }
        />
      ) : null}
      <main className={`flex-1 ${isAuthRoute ? 'bg-muted/20' : ''}`}>
        <div
          key={isDashboardRoute ? undefined : transitionKey}
          className={isDashboardRoute ? '' : 'page-transition'}
        >
          {shouldGateHomeShell ? (
            <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
              <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-5">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-4 w-2/3 max-w-xl" />
                <Skeleton className="h-4 w-1/2 max-w-lg" />
              </div>
            </div>
          ) : shouldShowDashboardEntryPlaceholder ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              Loading dashboard…
            </div>
          ) : shouldGateDashboard ? (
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
      {!isAuthRoute && !isDashboardRoute && !shouldGateHomeShell ? (
        <PublicFooter termsOpen={termsOpen} onOpenTerms={openTerms} />
      ) : null}
      {!isAuthRoute && !isDashboardRoute && !shouldGateHomeShell ? (
        <TermsModal open={termsOpen} onOpenChange={setTermsOpen} />
      ) : null}
      <Toaster />
    </div>
  )
}
